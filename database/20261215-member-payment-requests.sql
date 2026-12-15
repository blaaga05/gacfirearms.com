-- Member payment requests: the owner asks one member to pay a custom amount.
-- The member pays on Authorize.net's hosted page (invoice GAP...). Only the verified
-- Authorize.net webhook marks a request paid. Members can only see their own requests;
-- only the owner (gac_private.owners) can create, list or cancel them.
begin;

create table if not exists gac_private.payment_requests(
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.gac_profiles(user_id) on delete restrict,
  amount_cents integer not null check (amount_cents between 100 and 2500000),
  description text not null check (char_length(description) between 1 and 200),
  status text not null default 'open' check (status in ('open','paid','cancelled','review')),
  invoice text not null unique default ('GAP'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,17))),
  hosted_token text,
  token_expires_at timestamptz,
  transaction_id text unique,
  paid_cents integer,
  paid_at timestamptz,
  review_note text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists payment_requests_member_idx on gac_private.payment_requests(member_id,created_at desc);
revoke all on gac_private.payment_requests from public,anon,authenticated;

-- Owner: create a request for one active member.
create or replace function public.gac_owner_create_payment_request(p_member uuid,p_amount_cents integer,p_description text)
returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid; v_desc text:=btrim(coalesce(p_description,''));
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  if p_amount_cents is null or p_amount_cents<100 or p_amount_cents>2500000 then raise exception 'Enter an amount between $1.00 and $25,000.00'; end if;
  if char_length(v_desc)<1 or char_length(v_desc)>200 then raise exception 'Enter what the payment is for (up to 200 characters)'; end if;
  if not exists(select 1 from public.gac_profiles where user_id=p_member and status='active') then raise exception 'Choose an active member'; end if;
  insert into gac_private.payment_requests(member_id,amount_cents,description,created_by)
  values(p_member,p_amount_cents,v_desc,auth.uid()) returning id into v_id;
  return v_id;
end $function$;

-- Owner: cancel an unpaid request.
create or replace function public.gac_owner_cancel_payment_request(p_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  update gac_private.payment_requests set status='cancelled',hosted_token=null,token_expires_at=null,updated_at=now()
  where id=p_id and status='open';
  if not found then raise exception 'Only an open request can be cancelled'; end if;
end $function$;

-- Owner: list recent requests with member names.
create or replace function public.gac_owner_payment_requests()
returns table(id uuid,member_id uuid,callsign text,full_name text,amount_cents integer,description text,status text,invoice text,transaction_id text,paid_cents integer,paid_at timestamptz,review_note text,created_at timestamptz)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required'; end if;
  return query select r.id,r.member_id,p.callsign,p.full_name,r.amount_cents,r.description,r.status,r.invoice,r.transaction_id,r.paid_cents,r.paid_at,r.review_note,r.created_at
  from gac_private.payment_requests r join public.gac_profiles p on p.user_id=r.member_id
  order by r.created_at desc limit 200;
end $function$;

-- Member: their own open and recent requests (no tokens).
create or replace function public.gac_my_payment_requests()
returns table(id uuid,amount_cents integer,description text,status text,invoice text,paid_at timestamptz,created_at timestamptz)
language sql stable security definer set search_path to ''
as $function$
  select r.id,r.amount_cents,r.description,r.status,r.invoice,r.paid_at,r.created_at
  from gac_private.payment_requests r
  where r.member_id=auth.uid() and r.status<>'cancelled'
  order by (r.status='open') desc,r.created_at desc limit 50
$function$;

-- Server only: load (and optionally save) the hosted-page token for a member's open request.
create or replace function public.gac_payment_request_session(p_id uuid,p_member uuid,p_token text default null)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests;
begin
  select * into r from gac_private.payment_requests where id=p_id and member_id=p_member for update;
  if not found then raise exception 'Payment request not found'; end if;
  if r.status<>'open' then raise exception 'This payment request is no longer open'; end if;
  if p_token is not null then
    update gac_private.payment_requests set hosted_token=p_token,token_expires_at=now()+interval '14 minutes',updated_at=now() where id=p_id returning * into r;
  end if;
  return jsonb_build_object('id',r.id,'invoice',r.invoice,'amount_cents',r.amount_cents,'description',r.description,
    'token',case when r.token_expires_at>now() then r.hosted_token end,'expires_at',r.token_expires_at);
end $function$;

-- Server only (webhook): record a captured payment for a GAP invoice.
create or replace function public.gac_observe_payment_request(p_invoice text,p_transaction text,p_amount_cents integer,p_transaction_type text,p_response_code text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests;
begin
  select * into r from gac_private.payment_requests where invoice=p_invoice for update;
  if not found then return jsonb_build_object('outcome','ignored'); end if;
  if r.transaction_id=p_transaction then return jsonb_build_object('outcome','credited'); end if;
  if p_transaction_type<>'authCaptureTransaction' or p_response_code<>'1' then return jsonb_build_object('outcome','ignored'); end if;
  if r.status='open' and p_amount_cents=r.amount_cents then
    update gac_private.payment_requests set status='paid',transaction_id=p_transaction,paid_cents=p_amount_cents,paid_at=now(),hosted_token=null,token_expires_at=null,updated_at=now() where id=r.id;
    return jsonb_build_object('outcome','credited');
  end if;
  -- Paid after cancel, a second payment, or a wrong amount: keep it for the owner to review.
  update gac_private.payment_requests set status=case when status='paid' then status else 'review' end,
    review_note=left(coalesce(review_note||' | ','')||'Transaction '||p_transaction||' for '||(p_amount_cents/100.0)::numeric(12,2)||' needs review',1000),
    transaction_id=coalesce(transaction_id,p_transaction),paid_cents=coalesce(paid_cents,p_amount_cents),updated_at=now() where id=r.id;
  return jsonb_build_object('outcome','review');
end $function$;

revoke all on function public.gac_owner_create_payment_request(uuid,integer,text) from public,anon;
revoke all on function public.gac_owner_cancel_payment_request(uuid) from public,anon;
revoke all on function public.gac_owner_payment_requests() from public,anon;
revoke all on function public.gac_my_payment_requests() from public,anon;
grant execute on function public.gac_owner_create_payment_request(uuid,integer,text) to authenticated;
grant execute on function public.gac_owner_cancel_payment_request(uuid) to authenticated;
grant execute on function public.gac_owner_payment_requests() to authenticated;
grant execute on function public.gac_my_payment_requests() to authenticated;
revoke all on function public.gac_payment_request_session(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.gac_observe_payment_request(text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.gac_payment_request_session(uuid,uuid,text) to service_role;
grant execute on function public.gac_observe_payment_request(text,text,integer,text,text) to service_role;
commit;
