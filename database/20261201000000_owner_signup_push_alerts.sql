begin;

update gac_private.push_notification_settings
set enabled=jsonb_set(coalesce(enabled,'{}'::jsonb),'{owner_signup}','true'::jsonb,true),
    updated_at=clock_timestamp()
where singleton;

create table gac_private.owner_signup_push_queue (
  queue_id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in('pending','processing','sent','failed')),
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default clock_timestamp(),
  locked_until timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default clock_timestamp()
);
alter table gac_private.owner_signup_push_queue enable row level security;
revoke all on gac_private.owner_signup_push_queue from public,anon,authenticated,service_role;

create or replace function gac_private.queue_owner_signup_push()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into gac_private.owner_signup_push_queue(event_id)
  values(new.id)
  on conflict(event_id) do nothing;
  return new;
end
$function$;
revoke all on function gac_private.queue_owner_signup_push() from public,anon,authenticated,service_role;

create trigger gac_queue_owner_signup_push
after insert on auth.users
for each row execute function gac_private.queue_owner_signup_push();

create or replace function public.gac_owner_set_notification_enabled(p_type text,p_enabled boolean)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare result jsonb;
begin
  if auth.uid() is null or not public.gac_is_owner() then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if p_type is null or p_type not in
    ('collection_full','owner_message','owner_order','owner_signup','member_recognition','recognition_reminder','all_members','member_direct')
    or p_enabled is null then
    raise exception 'Choose a valid notification type and setting';
  end if;
  update gac_private.push_notification_settings
  set enabled=jsonb_set(enabled,array[p_type],to_jsonb(p_enabled),true),
      updated_at=clock_timestamp(),updated_by=auth.uid()
  where singleton returning enabled into result;
  return result;
end
$function$;

create or replace function public.gac_push_notification_enabled(p_type text)
returns boolean language plpgsql stable security definer set search_path to ''
as $function$
declare result boolean;
begin
  if (select auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception 'Service access required' using errcode='42501';
  end if;
  if p_type is null or p_type not in
    ('collection_full','owner_message','owner_order','owner_signup','member_recognition','recognition_reminder','all_members','member_direct') then
    raise exception 'Unknown notification type';
  end if;
  select coalesce((enabled->>p_type)::boolean,true) into result
  from gac_private.push_notification_settings where singleton;
  return coalesce(result,true);
end
$function$;

create or replace function public.gac_claim_owner_signup_pushes(p_limit integer default 20)
returns table(queue_id uuid,owner_ids uuid[])
language plpgsql
security definer
set search_path to ''
as $function$
declare v record;
begin
  if (select auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception 'Service access required' using errcode='42501';
  end if;

  update gac_private.owner_signup_push_queue
  set status='pending',locked_until=null
  where status='processing' and locked_until<=clock_timestamp();

  for v in
    select q.queue_id,
      (select coalesce(array_agg(o.user_id),'{}'::uuid[]) from gac_private.owners o) as owner_ids
    from gac_private.owner_signup_push_queue q
    where q.status='pending'
      and q.next_attempt_at<=clock_timestamp()
      and q.attempt_count<10
    order by q.created_at
    limit greatest(1,least(coalesce(p_limit,20),50))
    for update of q skip locked
  loop
    update gac_private.owner_signup_push_queue
    set status='processing',attempt_count=attempt_count+1,locked_until=clock_timestamp()+interval '5 minutes'
    where gac_private.owner_signup_push_queue.queue_id=v.queue_id;
    queue_id:=v.queue_id;
    owner_ids:=v.owner_ids;
    return next;
  end loop;
end
$function$;
revoke all on function public.gac_claim_owner_signup_pushes(integer) from public,anon,authenticated;
grant execute on function public.gac_claim_owner_signup_pushes(integer) to service_role;

create or replace function public.gac_finish_owner_signup_push(p_queue_id uuid,p_success boolean,p_error text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare attempts integer;
begin
  if (select auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception 'Service access required' using errcode='42501';
  end if;
  select attempt_count into attempts
  from gac_private.owner_signup_push_queue
  where queue_id=p_queue_id and status='processing'
  for update;
  if not found then return; end if;
  update gac_private.owner_signup_push_queue
  set status=case when p_success then 'sent' when attempts>=10 then 'failed' else 'pending' end,
      sent_at=case when p_success then clock_timestamp() else null end,
      locked_until=null,
      next_attempt_at=case when p_success then next_attempt_at else clock_timestamp()+make_interval(secs=>least(3600,15*(2^least(attempts,8))::integer)) end,
      last_error=case when p_success then null else left(coalesce(p_error,'Owner signup push failed.'),500) end
  where queue_id=p_queue_id;
end
$function$;
revoke all on function public.gac_finish_owner_signup_push(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.gac_finish_owner_signup_push(uuid,boolean,text) to service_role;

revoke all on function public.gac_owner_set_notification_enabled(text,boolean) from public,anon;
grant execute on function public.gac_owner_set_notification_enabled(text,boolean) to authenticated;
revoke all on function public.gac_push_notification_enabled(text) from public,anon,authenticated;
grant execute on function public.gac_push_notification_enabled(text) to service_role;

commit;