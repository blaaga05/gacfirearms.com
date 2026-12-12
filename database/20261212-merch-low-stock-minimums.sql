-- Owner-only low-stock minimums for merchandise (kept in gac_private so the public stock table does not expose them).
create table if not exists gac_private.merch_low_stock (
  product_id uuid not null references public.gac_merch_products(id) on delete cascade,
  size text not null,
  minimum integer not null check (minimum between 0 and 1000000),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (product_id, size));
alter table gac_private.merch_low_stock enable row level security;

create or replace function public.gac_owner_merch_low_stock()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('product_id',product_id,'size',size,'minimum',minimum)) from gac_private.merch_low_stock),'[]'::jsonb);
end $$;

create or replace function public.gac_owner_set_merch_low_stock(p_product uuid, p_size text, p_min integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  if p_min is not null and p_min not between 0 and 1000000 then raise exception 'Enter a minimum from 0 to 1,000,000'; end if;
  if not exists(select 1 from public.gac_merch_stock where product_id=p_product and size=p_size) then raise exception 'Product option not found'; end if;
  if p_min is null then delete from gac_private.merch_low_stock where product_id=p_product and size=p_size;
  else insert into gac_private.merch_low_stock(product_id,size,minimum) values(p_product,p_size,p_min)
       on conflict(product_id,size) do update set minimum=excluded.minimum, updated_at=clock_timestamp(); end if;
end $$;
revoke all on function public.gac_owner_merch_low_stock() from public, anon;
revoke all on function public.gac_owner_set_merch_low_stock(uuid,text,integer) from public, anon;
grant execute on function public.gac_owner_merch_low_stock() to authenticated;
grant execute on function public.gac_owner_set_merch_low_stock(uuid,text,integer) to authenticated;
