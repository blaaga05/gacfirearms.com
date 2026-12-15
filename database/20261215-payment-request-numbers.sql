-- Payment requests that include numbers in a callsign group.
--   number_mode 'owner':  the owner picks the numbers; they are reserved (shown as reserved) until paid or cancelled.
--   number_mode 'member': the member picks pick_count numbers when they pay; they are held for the payment window.
-- When Authorize.net confirms the payment, the numbers are assigned to the member as a normal paid order.
-- If a number is no longer free at that point, nothing is assigned and the request goes to review.
begin;

alter table gac_private.payment_requests
  add column if not exists collection_id uuid references public.gac_collections(id),
  add column if not exists number_mode text not null default 'none',
  add column if not exists numbers integer[],
  add column if not exists pick_count integer,
  add column if not exists acknowledgment text,
  add column if not exists acknowledged_at timestamptz,
  add column if not exists order_id uuid;
do $c$ begin
  if not exists(select 1 from pg_constraint where conname='payment_requests_number_mode_check') then
    alter table gac_private.payment_requests add constraint payment_requests_number_mode_check check (
      (number_mode='none' and collection_id is null) or
      (number_mode='owner' and collection_id is not null and cardinality(numbers)>=1) or
      (number_mode='member' and collection_id is not null and pick_count between 1 and 50));
  end if;
end $c$;

create or replace function gac_private.payment_request_group_ok(c public.gac_collections)
returns boolean language sql stable set search_path to ''
as $function$
  select c.archived_at is null and c.state in ('draft','open','closed') and c.is_test is not true
    and (c.recognition_at is null or c.recognition_at>clock_timestamp())
    and not exists(select 1 from public.gac_recognitions where collection_id=c.id)
    and not exists(select 1 from gac_private.recognition_entries where collection_id=c.id)
$function$;

-- A number is free for p_member if nobody owns it, no checkout/payment protects it, and it is not held or reserved
-- by anyone else (p_request's own owner reservation counts as free).
create or replace function gac_private.payment_request_number_free(p_collection uuid,p_number integer,p_member uuid,p_request uuid)
returns boolean language sql stable set search_path to ''
as $function$
  select not exists(select 1 from public.gac_numbers where collection_id=p_collection and edition_number=p_number)
    and not exists(select 1 from gac_private.payment_reservations where collection_id=p_collection and edition_number=p_number)
    and not gac_private.payment_check_pending(p_collection,p_number)
    and not exists(select 1 from gac_private.number_holds where collection_id=p_collection and edition_number=p_number and user_id<>p_member and expires_at>clock_timestamp())
    and not exists(select 1 from gac_private.owner_number_reservations where collection_id=p_collection and edition_number=p_number
                   and coalesce(reason,'')<>'Payment request '||p_request::text)
$function$;

-- Owner: request payment for numbers in a group.
create or replace function public.gac_owner_create_number_request(p_member uuid,p_collection uuid,p_numbers integer[],p_pick_count integer,p_amount_cents integer,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare c public.gac_collections; v_id uuid:=gen_random_uuid(); v_desc text:=btrim(coalesce(p_description,'')); nums integer[]; mode text; x integer;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  select * into c from public.gac_collections where id=p_collection for update;
  if not found or not gac_private.payment_request_group_ok(c) then raise exception 'Choose a live group that has not been recognized yet'; end if;
  if not exists(select 1 from public.gac_profiles where user_id=p_member and status='active') then raise exception 'Choose an active member'; end if;
  if p_amount_cents is null or p_amount_cents<100 or p_amount_cents>2500000 then raise exception 'Enter an amount between $1.00 and $25,000.00'; end if;
  if char_length(v_desc)<1 or char_length(v_desc)>200 then raise exception 'Enter what the payment is for (up to 200 characters)'; end if;
  if p_numbers is not null and cardinality(p_numbers)>0 then
    mode:='owner';
    select array_agg(distinct n order by n) into nums from unnest(p_numbers) n;
    if cardinality(nums)>50 or exists(select 1 from unnest(nums) n where n<1 or n>c.quantity) then raise exception 'Choose numbers from this group'; end if;
    foreach x in array nums loop
      if not gac_private.payment_request_number_free(c.id,x,p_member,v_id) then raise exception 'Number % is no longer available',x; end if;
    end loop;
  else
    mode:='member';
    if p_pick_count is null or p_pick_count<1 or p_pick_count>50 then raise exception 'Choose how many numbers the member picks (1–50)'; end if;
    if p_pick_count>(select count(*) from generate_series(1,c.quantity) g where gac_private.payment_request_number_free(c.id,g,p_member,v_id)) then raise exception 'Not enough open numbers in this group'; end if;
  end if;
  insert into gac_private.payment_requests(id,member_id,amount_cents,description,created_by,collection_id,number_mode,numbers,pick_count)
  values(v_id,p_member,p_amount_cents,v_desc,auth.uid(),c.id,mode,nums,case when mode='member' then p_pick_count end);
  if mode='owner' then
    insert into gac_private.owner_number_reservations(collection_id,edition_number,reserved_by,reason)
    select c.id,n,auth.uid(),'Payment request '||v_id::text from unnest(nums) n;
  end if;
  return v_id;
end $function$;

-- Owner cancel: also frees reserved/held numbers.
create or replace function public.gac_owner_cancel_payment_request(p_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  update gac_private.payment_requests set status='cancelled',hosted_token=null,token_expires_at=null,updated_at=now()
  where id=p_id and status='open' returning * into r;
  if not found then raise exception 'Only an open request can be cancelled'; end if;
  delete from gac_private.owner_number_reservations where reason='Payment request '||p_id::text;
  if r.collection_id is not null and r.numbers is not null then
    delete from gac_private.number_holds where collection_id=r.collection_id and user_id=r.member_id and edition_number=any(r.numbers);
  end if;
end $function$;

-- Owner list: add group and numbers.
drop function if exists public.gac_owner_payment_requests();
create or replace function public.gac_owner_payment_requests()
returns table(id uuid,member_id uuid,callsign text,full_name text,amount_cents integer,description text,status text,invoice text,transaction_id text,paid_cents integer,paid_at timestamptz,review_note text,created_at timestamptz,collection text,number_mode text,numbers integer[],pick_count integer)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  return query select r.id,r.member_id,p.callsign,p.full_name,r.amount_cents,r.description,r.status,r.invoice,r.transaction_id,r.paid_cents,r.paid_at,r.review_note,r.created_at,
    c.callsign,r.number_mode,r.numbers,r.pick_count
  from gac_private.payment_requests r join public.gac_profiles p on p.user_id=r.member_id left join public.gac_collections c on c.id=r.collection_id
  order by r.created_at desc limit 200;
end $function$;
revoke all on function public.gac_owner_payment_requests() from public,anon;
grant execute on function public.gac_owner_payment_requests() to authenticated;

-- Member list: add group and numbers.
drop function if exists public.gac_my_payment_requests();
create or replace function public.gac_my_payment_requests()
returns table(id uuid,amount_cents integer,description text,status text,invoice text,paid_at timestamptz,created_at timestamptz,collection_id uuid,collection text,number_mode text,numbers integer[],pick_count integer)
language sql stable security definer set search_path to ''
as $function$
  select r.id,r.amount_cents,r.description,r.status,r.invoice,r.paid_at,r.created_at,r.collection_id,c.callsign,r.number_mode,r.numbers,r.pick_count
  from gac_private.payment_requests r left join public.gac_collections c on c.id=r.collection_id
  where r.member_id=auth.uid() and r.status<>'cancelled'
  order by (r.status='open') desc,r.created_at desc limit 50
$function$;
revoke all on function public.gac_my_payment_requests() from public,anon;
grant execute on function public.gac_my_payment_requests() to authenticated;

-- Member: which numbers they can pick for a 'member' request.
create or replace function public.gac_payment_request_open_numbers(p_id uuid)
returns integer[] language plpgsql stable security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections;
begin
  select * into r from gac_private.payment_requests where id=p_id and member_id=auth.uid() and status='open' and number_mode='member';
  if not found then raise exception 'Payment request not found'; end if;
  select * into strict c from public.gac_collections where id=r.collection_id;
  return (select coalesce(array_agg(g order by g),'{}'::integer[]) from generate_series(1,c.quantity) g where gac_private.payment_request_number_free(c.id,g,r.member_id,r.id));
end $function$;
revoke all on function public.gac_payment_request_open_numbers(uuid) from public,anon;
grant execute on function public.gac_payment_request_open_numbers(uuid) to authenticated;

-- Server only: load/prepare the hosted page. For number requests it checks the numbers, records the
-- member's acknowledgment and (member mode) their picks, and holds the numbers for the payment window.
drop function if exists public.gac_payment_request_session(uuid,uuid,text);
create or replace function public.gac_payment_request_session(p_id uuid,p_member uuid,p_token text default null,p_numbers integer[] default null,p_acknowledgment text default null)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; nums integer[]; x integer;
begin
  select * into r from gac_private.payment_requests where id=p_id and member_id=p_member for update;
  if not found then raise exception 'Payment request not found'; end if;
  if r.status<>'open' then raise exception 'This payment request is no longer open'; end if;
  if r.number_mode<>'none' and p_token is null then
    select * into strict c from public.gac_collections where id=r.collection_id for update;
    if not gac_private.payment_request_group_ok(c) then raise exception 'This group is no longer taking numbers'; end if;
    if char_length(coalesce(p_acknowledgment,''))<20 then raise exception 'Acknowledgment required'; end if;
    if r.number_mode='member' then
      select array_agg(distinct n order by n) into nums from unnest(coalesce(p_numbers,'{}'::integer[])) n;
      if coalesce(cardinality(nums),0)<>r.pick_count then raise exception 'Choose % numbers',r.pick_count; end if;
      -- Changing picks after a payment page was opened would leave the old page pointing at other numbers.
      if r.token_expires_at>now() and r.numbers is distinct from nums then raise exception 'Finish or wait out the open payment page before changing numbers'; end if;
    else nums:=r.numbers; end if;
    foreach x in array nums loop
      if x<1 or x>c.quantity or not gac_private.payment_request_number_free(c.id,x,r.member_id,r.id) then raise exception 'Number % was just taken. Pick again.',x; end if;
    end loop;
    if r.number_mode='member' then
      delete from gac_private.number_holds where collection_id=c.id and edition_number=any(nums) and (user_id=r.member_id or expires_at<=clock_timestamp());
      insert into gac_private.number_holds(collection_id,edition_number,user_id,expires_at)
      select c.id,n,r.member_id,clock_timestamp()+interval '16 minutes' from unnest(nums) n;
    end if;
    update gac_private.payment_requests set numbers=nums,acknowledgment=left(p_acknowledgment,5000),acknowledged_at=now(),updated_at=now() where id=p_id returning * into r;
  end if;
  if p_token is not null then
    update gac_private.payment_requests set hosted_token=p_token,token_expires_at=now()+interval '14 minutes',updated_at=now() where id=p_id returning * into r;
  end if;
  return jsonb_build_object('id',r.id,'invoice',r.invoice,'amount_cents',r.amount_cents,'description',r.description,'numbers',r.numbers,
    'token',case when r.token_expires_at>now() then r.hosted_token end,'expires_at',r.token_expires_at);
end $function$;
revoke all on function public.gac_payment_request_session(uuid,uuid,text,integer[],text) from public,anon,authenticated;
grant execute on function public.gac_payment_request_session(uuid,uuid,text,integer[],text) to service_role;

-- Server only (webhook): record the payment and, for number requests, assign the numbers.
create or replace function public.gac_observe_payment_request(p_invoice text,p_transaction text,p_amount_cents integer,p_transaction_type text,p_response_code text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; p public.gac_profiles; x integer; oid uuid; blocked integer;
begin
  select * into r from gac_private.payment_requests where invoice=p_invoice for update;
  if not found then return jsonb_build_object('outcome','ignored'); end if;
  if r.transaction_id=p_transaction then return jsonb_build_object('outcome',case when r.status='paid' then 'credited' else 'review' end); end if;
  if p_transaction_type<>'authCaptureTransaction' or p_response_code<>'1' then return jsonb_build_object('outcome','ignored'); end if;
  if r.status='open' and p_amount_cents=r.amount_cents then
    if r.number_mode<>'none' then
      select * into c from public.gac_collections where id=r.collection_id for update;
      select * into p from public.gac_profiles where user_id=r.member_id;
      if r.numbers is null or r.acknowledged_at is null then blocked:=-1;
      elsif not gac_private.payment_request_group_ok(c) then blocked:=0;
      else
        foreach x in array r.numbers loop
          if not gac_private.payment_request_number_free(c.id,x,r.member_id,r.id) then blocked:=x; exit; end if;
        end loop;
      end if;
      if blocked is not null then
        update gac_private.payment_requests set status='review',transaction_id=p_transaction,paid_cents=p_amount_cents,paid_at=now(),hosted_token=null,token_expires_at=null,updated_at=now(),
          review_note=case when blocked=-1 then 'Paid, but no numbers were chosen. Assign numbers or refund.'
                           when blocked=0 then 'Paid after the group closed for numbers. Assign numbers or refund.'
                           else 'Paid, but #'||blocked||' was taken by then. Assign other numbers or refund.' end
        where id=r.id;
        return jsonb_build_object('outcome','review');
      end if;
      delete from gac_private.owner_number_reservations where collection_id=c.id and reason='Payment request '||r.id::text;
      delete from gac_private.number_holds where collection_id=c.id and edition_number=any(r.numbers);
      insert into public.gac_orders(user_id,collection_id,payment_reference,amount_cents,currency,paid_at,acknowledgment,acknowledged_at)
      values(r.member_id,c.id,'AUTHNET-'||p_transaction,p_amount_cents,c.currency,clock_timestamp(),r.acknowledgment,r.acknowledged_at) returning id into oid;
      insert into public.gac_numbers(collection_id,edition_number,order_id,user_id,callsign_at_purchase)
      select c.id,n,oid,r.member_id,p.callsign from unnest(r.numbers) n;
    end if;
    update gac_private.payment_requests set status='paid',transaction_id=p_transaction,paid_cents=p_amount_cents,paid_at=now(),order_id=oid,hosted_token=null,token_expires_at=null,updated_at=now() where id=r.id;
    return jsonb_build_object('outcome','credited');
  end if;
  update gac_private.payment_requests set status=case when status='paid' then status else 'review' end,
    review_note=left(coalesce(review_note||' | ','')||'Transaction '||p_transaction||' for '||(p_amount_cents/100.0)::numeric(12,2)||' needs review',1000),
    transaction_id=coalesce(transaction_id,p_transaction),paid_cents=coalesce(paid_cents,p_amount_cents),updated_at=now() where id=r.id;
  return jsonb_build_object('outcome','review');
end $function$;
revoke all on function public.gac_observe_payment_request(text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.gac_observe_payment_request(text,text,integer,text,text) to service_role;

revoke all on function public.gac_owner_create_number_request(uuid,uuid,integer[],integer,integer,text) from public,anon;
grant execute on function public.gac_owner_create_number_request(uuid,uuid,integer[],integer,integer,text) to authenticated;
revoke all on function gac_private.payment_request_group_ok(public.gac_collections) from public,anon,authenticated;
revoke all on function gac_private.payment_request_number_free(uuid,integer,uuid,uuid) from public,anon,authenticated;
commit;
