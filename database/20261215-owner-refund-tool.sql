-- Owner refund tool: refund selected numbers of a card-paid logo order from the site.
-- The edge function gac-owner-refund sends the void/refund to Authorize.net. Number release still goes
-- through the existing verified path (refund credit observed from the gateway -> gac_owner_refund_release,
-- or the void/full-refund trigger), so nothing is released before Authorize.net confirms the money moved.
-- Partial refunds on a charge that has not settled yet wait in a queue that is retried hourly.
begin;

create table if not exists gac_private.owner_refund_requests(
  id uuid primary key default gen_random_uuid(),
  checkout_id uuid not null references gac_private.authorizenet_checkouts(id),
  order_id uuid not null,
  transaction_id text not null,
  numbers integer[] not null,
  amount_cents integer not null check (amount_cents>0),
  full_refund boolean not null,
  status text not null default 'starting' check (status in ('starting','waiting_settlement','sent','released','failed','cancelled')),
  method text check (method in ('void','refund')),
  refund_transaction_id text,
  error text,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists owner_refund_requests_checkout_idx on gac_private.owner_refund_requests(checkout_id,created_at desc);
revoke all on gac_private.owner_refund_requests from public,anon,authenticated;

-- Owner: card-paid logo orders that still have numbers in groups that allow release.
create or replace function public.gac_owner_refundable_orders(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.paid_at desc),'[]'::jsonb) from (
    select o.id as order_id,c.callsign as collection,o.paid_at,i.transaction_id,i.amount_cents,
      i.amount_cents/greatest(cardinality(i.numbers),1) as unit_cents,
      (i.amount_cents % greatest(cardinality(i.numbers),1))=0 as exact_unit,
      (select coalesce(array_agg(n.edition_number order by n.edition_number),'{}'::integer[]) from public.gac_numbers n where n.order_id=o.id) as numbers,
      gac_private.refund_credit(i.id) as refunded_cents,
      o.payment_status,
      c.state='open' and c.archived_at is null and (c.recognition_at is null or c.recognition_at>clock_timestamp())
        and not exists(select 1 from public.gac_recognitions where collection_id=c.id)
        and not exists(select 1 from gac_private.recognition_entries where collection_id=c.id) as can_release,
      exists(select 1 from gac_private.owner_refund_requests r where r.checkout_id=i.id and r.status in ('starting','waiting_settlement','sent')) as refund_in_progress
    from public.gac_orders o
    join gac_private.authorizenet_checkouts i on i.order_id=o.id
    join public.gac_collections c on c.id=o.collection_id
    where o.user_id=p_member and o.is_test is not true and i.transaction_id is not null
      and o.payment_status in ('paid','partially_refunded','refund_pending')
      and exists(select 1 from public.gac_numbers n where n.order_id=o.id)
    limit 50) x);
end $function$;

-- Owner: recent refund requests and their status.
create or replace function public.gac_owner_refund_requests()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.created_at desc),'[]'::jsonb) from (
    select r.id,r.status,r.method,r.numbers,r.amount_cents,r.full_refund,r.refund_transaction_id,r.error,r.created_at,r.updated_at,
      p.callsign,c.callsign as collection
    from gac_private.owner_refund_requests r
    join gac_private.authorizenet_checkouts i on i.id=r.checkout_id
    join public.gac_profiles p on p.user_id=i.user_id
    join public.gac_collections c on c.id=i.collection_id
    order by r.created_at desc limit 30) x);
end $function$;

-- Owner: cancel a partial refund that is still waiting for the charge to settle (nothing was sent yet).
create or replace function public.gac_owner_cancel_refund_request(p_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  update gac_private.owner_refund_requests set status='cancelled',updated_at=now() where id=p_id and status='waiting_settlement';
  if not found then raise exception 'Only a waiting refund can be cancelled'; end if;
end $function$;

-- Server only: validate and record a refund request for an owner.
create or replace function public.gac_refund_request_begin(p_order uuid,p_numbers integer[],p_actor uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare i gac_private.authorizenet_checkouts; o public.gac_orders; c public.gac_collections; held integer[]; unit integer; credit bigint; amt integer; is_full boolean; rid uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  if not exists(select 1 from gac_private.owners where user_id=p_actor) then raise exception 'Owner access required'; end if;
  select * into o from public.gac_orders where id=p_order for update;
  if not found then raise exception 'Order not found'; end if;
  select * into i from gac_private.authorizenet_checkouts where order_id=o.id for update;
  if not found or i.transaction_id is null then raise exception 'Only card payments made on the site can be refunded here'; end if;
  select * into strict c from public.gac_collections where id=o.collection_id;
  if c.state<>'open' or c.archived_at is not null or (c.recognition_at is not null and c.recognition_at<=clock_timestamp())
     or exists(select 1 from public.gac_recognitions where collection_id=c.id)
     or exists(select 1 from gac_private.recognition_entries where collection_id=c.id) then
    raise exception 'This group is closed or recognized. Refund it in Authorize.net; numbers stay in history.'; end if;
  if exists(select 1 from gac_private.owner_refund_requests where checkout_id=i.id and status in ('starting','waiting_settlement','sent')) then
    raise exception 'A refund for this payment is already in progress'; end if;
  if p_numbers is null or cardinality(p_numbers)<1 or cardinality(p_numbers)<>(select count(distinct x) from unnest(p_numbers) x) then raise exception 'Choose the numbers to refund'; end if;
  select coalesce(array_agg(edition_number order by edition_number),'{}'::integer[]) into held from public.gac_numbers where order_id=o.id;
  if exists(select 1 from unnest(p_numbers) x where x<>all(held)) then raise exception 'A selected number no longer belongs to this purchase'; end if;
  if i.amount_cents % cardinality(i.numbers)<>0 then raise exception 'This payment needs a manual refund: the per-number price is not exact'; end if;
  unit:=i.amount_cents/cardinality(i.numbers); amt:=unit*cardinality(p_numbers); credit:=gac_private.refund_credit(i.id);
  if amt+credit>i.amount_cents then raise exception 'Refund would be more than the amount paid'; end if;
  is_full:= credit=0 and cardinality(p_numbers)=cardinality(held) and amt=i.amount_cents;
  insert into gac_private.owner_refund_requests(checkout_id,order_id,transaction_id,numbers,amount_cents,full_refund,created_by)
  values(i.id,o.id,i.transaction_id,(select array_agg(x order by x) from unnest(p_numbers) x),amt,is_full,p_actor) returning id into rid;
  return jsonb_build_object('id',rid,'transaction_id',i.transaction_id,'amount_cents',amt,'full_refund',is_full,'unit_cents',unit,'callsign',(select callsign from public.gac_profiles where user_id=o.user_id),'collection',c.callsign);
end $function$;

-- Server only: update a request after talking to Authorize.net.
create or replace function public.gac_refund_request_update(p_id uuid,p_status text,p_method text default null,p_refund_transaction text default null,p_error text default null)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  update gac_private.owner_refund_requests set status=p_status,method=coalesce(p_method,method),
    refund_transaction_id=coalesce(p_refund_transaction,refund_transaction_id),error=left(p_error,500),updated_at=now() where id=p_id;
end $function$;

-- Server only: queued partial refunds to retry.
create or replace function public.gac_refund_requests_waiting()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'status',status,'method',method,'refund_transaction_id',refund_transaction_id,'transaction_id',transaction_id,'amount_cents',amount_cents,'full_refund',full_refund,'numbers',numbers) order by created_at),'[]'::jsonb)
    from gac_private.owner_refund_requests where status in ('waiting_settlement','sent') and created_at>now()-interval '30 days');
end $function$;

-- Server only: release the request's numbers once the gateway refund credit is recorded.
-- Runs the existing owner release (same checks and audit) as the owner who asked for the refund.
create or replace function public.gac_refund_request_release(p_id uuid)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.owner_refund_requests; still integer[]; result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  select * into strict r from gac_private.owner_refund_requests where id=p_id for update;
  select coalesce(array_agg(edition_number),'{}'::integer[]) into still from public.gac_numbers where order_id=r.order_id and edition_number=any(r.numbers);
  if cardinality(still)=0 then
    update gac_private.owner_refund_requests set status='released',updated_at=now() where id=p_id;
    return jsonb_build_object('released',0,'already',true);
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',r.created_by,'role','authenticated')::text,true);
  perform set_config('request.jwt.claim.sub',r.created_by::text,true);
  result:=public.gac_owner_refund_release(r.transaction_id,still);
  update gac_private.owner_refund_requests set status='released',updated_at=now() where id=p_id;
  return result;
end $function$;

-- Hourly retry of queued refunds, using the same token and endpoint host as the payment recovery job.
create or replace function gac_private.invoke_owner_refund_queue()
returns bigint language plpgsql security definer set search_path to ''
as $function$
declare endpoint text; token text; request_id bigint;
begin
  if not exists(select 1 from gac_private.owner_refund_requests where status in ('waiting_settlement','sent') and created_at>now()-interval '30 days') then return null; end if;
  select replace(s.endpoint,'gac-payment-recovery','gac-owner-refund') into strict endpoint from gac_private.payment_recovery_state s where singleton;
  select decrypted_secret into strict token from vault.decrypted_secrets where name='gac_payment_recovery_token';
  select net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','x-gac-recovery-token',token),body:='{"action":"process_queue"}'::jsonb,timeout_milliseconds:=60000) into request_id;
  return request_id;
end $function$;

revoke all on function public.gac_owner_refundable_orders(uuid) from public,anon;
revoke all on function public.gac_owner_refund_requests() from public,anon;
grant execute on function public.gac_owner_refundable_orders(uuid) to authenticated;
grant execute on function public.gac_owner_refund_requests() to authenticated;
revoke all on function public.gac_owner_cancel_refund_request(uuid) from public,anon;
grant execute on function public.gac_owner_cancel_refund_request(uuid) to authenticated;
revoke all on function public.gac_refund_request_begin(uuid,integer[],uuid) from public,anon,authenticated;
revoke all on function public.gac_refund_request_update(uuid,text,text,text,text) from public,anon,authenticated;
revoke all on function public.gac_refund_requests_waiting() from public,anon,authenticated;
revoke all on function public.gac_refund_request_release(uuid) from public,anon,authenticated;
grant execute on function public.gac_refund_request_begin(uuid,integer[],uuid) to service_role;
grant execute on function public.gac_refund_request_update(uuid,text,text,text,text) to service_role;
grant execute on function public.gac_refund_requests_waiting() to service_role;
grant execute on function public.gac_refund_request_release(uuid) to service_role;
revoke all on function gac_private.invoke_owner_refund_queue() from public,anon,authenticated;

select cron.schedule('gac-owner-refund-queue','17 * * * *','select gac_private.invoke_owner_refund_queue()');
commit;
