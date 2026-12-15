-- Owner 10-minute recognition reminder.
-- The owner (gac_private.owners) now gets the existing 10-minute reminder for every scheduled,
-- live recognition, whether or not they hold a number. Members still get it only for collections
-- they hold a number in. Same queue, same push, same template; no second notification type.
begin;

create or replace function gac_private.queue_recognition_reminders(p_collection_id uuid)
returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update gac_private.recognition_reminder_push_queue q
  set status='cancelled',locked_until=null,last_error='Recognition schedule or member preference changed.'
  where q.collection_id=p_collection_id
    and q.status='pending'
    and not exists (
      select 1
      from public.gac_collections c
      join public.gac_profiles p on p.user_id=q.member_id
      where c.id=p_collection_id
        and c.recognition_at=q.recognition_at
        and c.recognition_at>clock_timestamp()
        and c.is_test is not true
        and c.archived_at is null
        and p.status='active'
        and p.recognition_reminders_enabled is true
        and (
          exists(select 1 from gac_private.owners o where o.user_id=q.member_id)
          or exists(select 1 from public.gac_numbers n where n.collection_id=c.id and n.user_id=q.member_id)
        )
    );

  insert into gac_private.recognition_reminder_push_queue(
    collection_id,member_id,recognition_at,reminder_at
  )
  select distinct c.id,p.user_id,c.recognition_at,c.recognition_at-interval '10 minutes'
  from public.gac_collections c
  join (
    select n.user_id from public.gac_numbers n where n.collection_id=p_collection_id
    union
    select o.user_id from gac_private.owners o
  ) who on true
  join public.gac_profiles p on p.user_id=who.user_id
  where c.id=p_collection_id
    and c.recognition_at>=clock_timestamp()+interval '10 minutes'
    and c.is_test is not true
    and c.archived_at is null
    and p.status='active'
    and p.recognition_reminders_enabled is true
  on conflict(collection_id,member_id,recognition_at) do nothing;
end
$function$;
revoke all on function gac_private.queue_recognition_reminders(uuid) from public,anon,authenticated,service_role;

create or replace function gac_private.queue_recognition_reminders_after_profile()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare r record;
begin
  if new.recognition_reminders_enabled is true and new.status='active' then
    for r in
      select distinct n.collection_id
      from public.gac_numbers n
      where n.user_id=new.user_id
      union
      select c.id
      from public.gac_collections c
      where exists(select 1 from gac_private.owners o where o.user_id=new.user_id)
        and c.recognition_at>clock_timestamp()
        and c.archived_at is null
    loop
      perform gac_private.queue_recognition_reminders(r.collection_id);
    end loop;
  else
    update gac_private.recognition_reminder_push_queue
    set status='cancelled',locked_until=null,last_error='Member disabled recognition reminders or became inactive.'
    where member_id=new.user_id and status='pending';
  end if;
  return new;
end
$function$;
revoke all on function gac_private.queue_recognition_reminders_after_profile() from public,anon,authenticated,service_role;

-- Queue the owner for recognitions already scheduled.
do $backfill$
declare r record;
begin
  for r in
    select id from public.gac_collections
    where recognition_at>=clock_timestamp()+interval '10 minutes'
      and archived_at is null and is_test is not true
  loop
    perform gac_private.queue_recognition_reminders(r.id);
  end loop;
end
$backfill$;

commit;
