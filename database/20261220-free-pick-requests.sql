-- Free pick: the owner sends a member a no-charge request to pick N numbers in a live group
-- (for example, credit carried over from a previous group). The member picks from the open
-- numbers and taps "Claim numbers". The numbers are assigned right away as a complimentary
-- order ($0), with no Authorize.net checkout. Works while number selection is paused, like
-- the paid "member picks" requests.
begin;

-- Allow $0 only for member-pick number requests.
alter table gac_private.payment_requests drop constraint if exists payment_requests_amount_cents_check;
alter table gac_private.payment_requests add constraint payment_requests_amount_cents_check check (
  (amount_cents between 100 and 2500000) or (amount_cents=0 and number_mode='member'));

-- Owner create: an amount of 0 is accepted for member-pick requests (a free pick).
create or replace function public.gac_owner_create_number_request(p_member uuid,p_collection uuid,p_numbers integer[],p_pick_count integer,p_amount_cents integer,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare c public.gac_collections; v_id uuid:=gen_random_uuid(); v_desc text:=btrim(coalesce(p_description,'')); nums integer[]; mode text; x integer;
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  select * into c from public.gac_collections where id=p_collection for update;
  if not found or not gac_private.payment_request_group_ok(c) then raise exception 'Choose a live group that has not been recognized yet'; end if;
  if not exists(select 1 from public.gac_profiles where user_id=p_member and status='active') then raise exception 'Choose an active member'; end if;
  if p_amount_cents is null or (p_amount_cents<>0 and (p_amount_cents<100 or p_amount_cents>2500000)) then raise exception 'Enter an amount between $1.00 and $25,000.00'; end if;
  if char_length(v_desc)<1 or char_length(v_desc)>200 then raise exception 'Enter what the payment is for (up to 200 characters)'; end if;
  if p_numbers is not null and cardinality(p_numbers)>0 then
    if p_amount_cents=0 then raise exception 'To give numbers you pick for free, use Manual assignment'; end if;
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

-- Member: claim a free pick. Assigns the numbers immediately as a complimentary order.
create or replace function public.gac_claim_free_pick(p_id uuid,p_numbers integer[],p_acknowledgment text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; p public.gac_profiles; nums integer[]; x integer; oid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  select * into r from gac_private.payment_requests where id=p_id and member_id=auth.uid() for update;
  if not found or r.amount_cents<>0 or r.number_mode<>'member' then raise exception 'Free pick not found'; end if;
  if r.status='paid' and r.order_id is not null then
    return jsonb_build_object('id',r.id,'numbers',r.numbers,'order_id',r.order_id,'already',true);
  end if;
  if r.status<>'open' then raise exception 'This free pick is no longer open'; end if;
  select * into strict p from public.gac_profiles where user_id=r.member_id;
  if p.status<>'active' then raise exception 'Active membership required' using errcode='42501'; end if;
  select * into strict c from public.gac_collections where id=r.collection_id for update;
  if not gac_private.payment_request_group_ok(c) then raise exception 'This group is no longer taking numbers. Message GAC.'; end if;
  if char_length(coalesce(p_acknowledgment,''))<20 then raise exception 'Acknowledgment required'; end if;
  select array_agg(distinct n order by n) into nums from unnest(coalesce(p_numbers,'{}'::integer[])) n;
  if coalesce(cardinality(nums),0)<>r.pick_count then raise exception 'Choose % numbers',r.pick_count; end if;
  foreach x in array nums loop
    if x<1 or x>c.quantity or not gac_private.payment_request_number_free(c.id,x,r.member_id,r.id) then raise exception 'Number % was just taken. Pick again.',x; end if;
  end loop;
  delete from gac_private.number_holds where collection_id=c.id and edition_number=any(nums);
  insert into public.gac_orders(user_id,collection_id,payment_reference,amount_cents,currency,paid_at,assignment_kind,acknowledgment,acknowledged_at)
  values(r.member_id,c.id,'FREE-PICK-'||r.id::text,0,c.currency,clock_timestamp(),'complimentary',left(p_acknowledgment,5000),now()) returning id into oid;
  insert into public.gac_numbers(collection_id,edition_number,order_id,user_id,callsign_at_purchase)
  select c.id,n,oid,r.member_id,p.callsign from unnest(nums) n;
  update gac_private.payment_requests set status='paid',numbers=nums,acknowledgment=left(p_acknowledgment,5000),acknowledged_at=now(),
    paid_cents=0,paid_at=now(),order_id=oid,hosted_token=null,token_expires_at=null,updated_at=now() where id=r.id;
  return jsonb_build_object('id',r.id,'numbers',nums,'order_id',oid,'already',false);
end $function$;
revoke all on function public.gac_claim_free_pick(uuid,integer[],text) from public,anon;
grant execute on function public.gac_claim_free_pick(uuid,integer[],text) to authenticated;

-- A free pick never opens an Authorize.net page.
create or replace function public.gac_payment_request_session(p_id uuid, p_member uuid, p_token text default null::text, p_numbers integer[] default null::integer[], p_acknowledgment text default null::text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; nums integer[]; x integer;
begin
  select * into r from gac_private.payment_requests where id=p_id and member_id=p_member for update;
  if not found then raise exception 'Payment request not found'; end if;
  if r.status<>'open' then raise exception 'This payment request is no longer open'; end if;
  if r.amount_cents=0 then raise exception 'This is a free pick. Tap Claim numbers instead.'; end if;
  if r.number_mode<>'none' and p_token is null then
    select * into strict c from public.gac_collections where id=r.collection_id for update;
    if not gac_private.payment_request_group_ok(c) then raise exception 'This group is no longer taking numbers'; end if;
    if char_length(coalesce(p_acknowledgment,''))<20 then raise exception 'Acknowledgment required'; end if;
    if r.number_mode='member' then
      select array_agg(distinct n order by n) into nums from unnest(coalesce(p_numbers,'{}'::integer[])) n;
      if coalesce(cardinality(nums),0)<>r.pick_count then raise exception 'Choose % numbers',r.pick_count; end if;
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
    'token',case when r.token_expires_at>now()+interval '12 minutes' then r.hosted_token end,'expires_at',r.token_expires_at);
end $function$;

-- Owner alert wording for a claimed free pick.
create or replace function gac_private.payment_request_owner_alert()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare who text; amt text; ids uuid[]; grp text;
begin
  if new.status not in ('paid','review') or new.status is not distinct from old.status then return new; end if;
  select callsign into who from public.gac_profiles where user_id=new.member_id;
  amt:='$'||to_char(coalesce(new.paid_cents,new.amount_cents)/100.0,'FM999,999,990.00');
  ids:=gac_private.appointment_owner_ids();
  if cardinality(ids)>0 then
    if new.amount_cents=0 and new.status='paid' then
      select callsign into grp from public.gac_collections where id=new.collection_id;
      insert into gac_private.appointment_push_queue(appointment_id,kind,recipients,title,body,send_at,url)
      values(null,'payment_request_paid',ids,'Free pick claimed',
        left(coalesce(who,'A member')||' picked '||coalesce((select string_agg('#'||n,', ' order by n) from unnest(new.numbers) n),'their numbers')||' in '||coalesce(grp,'the group')||'.',300),
        clock_timestamp(),'/account.html#payments');
      return new;
    end if;
    insert into gac_private.appointment_push_queue(appointment_id,kind,recipients,title,body,send_at,url)
    values(null,'payment_request_'||new.status,ids,
      case when new.status='paid' then 'Payment received' else 'Payment needs review' end,
      left(coalesce(who,'A member')||case when new.status='paid' then ' paid ' else ' sent ' end||amt||' for '||new.description||case when new.status='review' then '. Open Payments to review it.' else '.' end,300),
      clock_timestamp(),'/account.html#payments');
  end if;
  return new;
end $function$;

commit;
