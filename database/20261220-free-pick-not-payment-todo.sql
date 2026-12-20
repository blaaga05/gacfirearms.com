-- Claimed free picks are not payments: keep them out of the Payments "To do" count/badge,
-- and send the owner's "Free pick claimed" alert to Number holds instead of Payments.
create or replace function public.gac_owner_payment_request_updates()
 returns integer language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select count(*)::integer from gac_private.payment_requests where amount_cents<>0 and status in ('paid','review') and (owner_seen_at is null or owner_seen_at<updated_at));
end $function$;

create or replace function public.gac_owner_mark_payment_requests_seen()
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  update gac_private.payment_requests set owner_seen_at=clock_timestamp() where status in ('paid','review') and (owner_seen_at is null or owner_seen_at<updated_at);
end $function$;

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
      values(null,'free_pick_claimed',ids,'Free pick claimed',
        left(coalesce(who,'A member')||' picked '||coalesce((select string_agg('#'||n,', ' order by n) from unnest(new.numbers) n),'their numbers')||' in '||coalesce(grp,'the group')||'.',300),
        clock_timestamp(),'/account.html#numberHolds');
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

-- Clear any free picks already counted as unseen payment updates.
update gac_private.payment_requests set owner_seen_at=clock_timestamp() where amount_cents=0 and status in ('paid','review') and (owner_seen_at is null or owner_seen_at<updated_at);
