-- Member notification switches: 10-minute reminder (column already exists), private-message alerts, group/announcement alerts.
alter table public.gac_profiles
  add column if not exists push_messages_enabled boolean not null default true,
  add column if not exists push_announcements_enabled boolean not null default true,
  add column if not exists recognition_reminders_enabled boolean not null default true;

create or replace function public.gac_set_my_push_preferences(
  p_reminders boolean, p_messages boolean, p_announcements boolean)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode='42501';
  end if;
  if p_reminders is null or p_messages is null or p_announcements is null then
    raise exception 'Choose on or off for each notification';
  end if;
  update public.gac_profiles
  set recognition_reminders_enabled=p_reminders,
      push_messages_enabled=p_messages,
      push_announcements_enabled=p_announcements
  where user_id=auth.uid()
  returning jsonb_build_object(
    'recognition_reminders_enabled',recognition_reminders_enabled,
    'push_messages_enabled',push_messages_enabled,
    'push_announcements_enabled',push_announcements_enabled) into result;
  return result;
end
$f$;
revoke all on function public.gac_set_my_push_preferences(boolean,boolean,boolean) from public,anon;
grant execute on function public.gac_set_my_push_preferences(boolean,boolean,boolean) to authenticated;
