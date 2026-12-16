-- New-member guided tour: remember who has finished (or skipped) it so it shows once per account, on any device.
alter table public.gac_profiles add column if not exists tour_seen_at timestamptz;
-- Members who already exist have been around the site; only brand-new accounts get the tour automatically.
update public.gac_profiles set tour_seen_at = now() where tour_seen_at is null;
-- profile reads use column grants, so the new column must be granted or select('*') would fail.
grant select (tour_seen_at) on public.gac_profiles to authenticated;

create or replace function public.gac_mark_tour_seen()
returns void language sql security definer set search_path to ''
as $$ update public.gac_profiles set tour_seen_at = now() where user_id = auth.uid() and tour_seen_at is null $$;
revoke all on function public.gac_mark_tour_seen() from public, anon;
grant execute on function public.gac_mark_tour_seen() to authenticated;
