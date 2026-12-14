-- Running number for GAC SKUs (GAC-[type][N/U]-[maker]-YY-NNNN). Applied to live and sandbox 2026-12-13.
create table if not exists public.gac_sku_counters (
  year_2 text primary key check (year_2 ~ '^\d{2}$'),
  last_number integer not null default 0 check (last_number between 0 and 9999),
  updated_at timestamptz not null default now()
);
alter table public.gac_sku_counters enable row level security;
revoke all on public.gac_sku_counters from anon, authenticated;

create or replace function public.gac_next_sku_number(p_year text, p_floor integer default 0)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_year !~ '^\d{2}$' then raise exception 'Invalid year'; end if;
  insert into public.gac_sku_counters(year_2, last_number) values (p_year, greatest(coalesce(p_floor,0),0) + 1)
  on conflict (year_2) do update set last_number = greatest(public.gac_sku_counters.last_number, coalesce(p_floor,0)) + 1, updated_at = now()
  returning last_number into n;
  return n;
end $$;
revoke all on function public.gac_next_sku_number(text, integer) from public, anon, authenticated;
grant execute on function public.gac_next_sku_number(text, integer) to service_role;
