-- Applied to live (GAC Website) and sandbox (GAC Payment Sandbox) on 2026-12-17.
-- Owner alerts for payment requests: phone push when a request is paid or needs review, and an
-- in-site "unseen update" marker for the owner's Payments To do list / shield badge.
alter table gac_private.payment_requests add column if not exists owner_seen_at timestamptz;
update gac_private.payment_requests set owner_seen_at=now() where owner_seen_at is null and status in ('paid','review');
alter table gac_private.appointment_push_queue add column if not exists url text;

create or replace function gac_private.payment_request_owner_alert() returns trigger
language plpgsql security definer set search_path to '' as $f$
declare who text; amt text; ids uuid[];
begin
  if new.status not in ('paid','review') or new.status is not distinct from old.status then return new; end if;
  select callsign into who from public.gac_profiles where user_id=new.member_id;
  amt:='$'||to_char(coalesce(new.paid_cents,new.amount_cents)/100.0,'FM999,999,990.00');
  ids:=gac_private.appointment_owner_ids();
  if cardinality(ids)>0 then
    insert into gac_private.appointment_push_queue(appointment_id,kind,recipients,title,body,send_at,url)
    values(null,'payment_request_'||new.status,ids,
      case when new.status='paid' then 'Payment received' else 'Payment needs review' end,
      left(coalesce(who,'A member')||case when new.status='paid' then ' paid ' else ' sent ' end||amt||' for '||new.description||case when new.status='review' then '. Open Payments to review it.' else '.' end,300),
      clock_timestamp(),'/account.html#payments');
  end if;
  return new;
end $f$;
revoke all on function gac_private.payment_request_owner_alert() from public;
drop trigger if exists payment_request_owner_alert on gac_private.payment_requests;
create trigger payment_request_owner_alert after update of status on gac_private.payment_requests
  for each row execute function gac_private.payment_request_owner_alert();

drop function if exists public.gac_claim_appointment_pushes(integer);
create function public.gac_claim_appointment_pushes(p_limit integer default 20)
returns table(queue_id uuid, recipients uuid[], title text, body text, url text)
language plpgsql security definer set search_path to '' as $f$
#variable_conflict use_column
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'Service access required'; end if;
  return query update gac_private.appointment_push_queue q set status='processing',locked_until=clock_timestamp()+interval '2 minutes',attempt_count=q.attempt_count+1
  where q.queue_id in (select x.queue_id from gac_private.appointment_push_queue x where (x.status='pending' or (x.status='processing' and x.locked_until<clock_timestamp())) and x.send_at<=clock_timestamp() and x.attempt_count<5 order by x.send_at limit greatest(1,least(p_limit,50)) for update skip locked)
  returning q.queue_id,q.recipients,q.title,q.body,q.url;
end $f$;
revoke all on function public.gac_claim_appointment_pushes(integer) from public, anon, authenticated;
grant execute on function public.gac_claim_appointment_pushes(integer) to service_role;

create or replace function public.gac_owner_payment_request_updates() returns integer
language plpgsql stable security definer set search_path to '' as $f$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select count(*)::integer from gac_private.payment_requests where status in ('paid','review') and (owner_seen_at is null or owner_seen_at<updated_at));
end $f$;
create or replace function public.gac_owner_mark_payment_requests_seen() returns void
language plpgsql security definer set search_path to '' as $f$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  update gac_private.payment_requests set owner_seen_at=clock_timestamp() where status in ('paid','review') and (owner_seen_at is null or owner_seen_at<updated_at);
end $f$;
revoke all on function public.gac_owner_payment_request_updates() from public, anon;
revoke all on function public.gac_owner_mark_payment_requests_seen() from public, anon;
grant execute on function public.gac_owner_payment_request_updates() to authenticated;
grant execute on function public.gac_owner_mark_payment_requests_seen() to authenticated;
