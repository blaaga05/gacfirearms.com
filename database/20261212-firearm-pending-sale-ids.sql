-- Public list of firearm ids with a held card awaiting GAC review (shown as "Pending sale" in the shop).
create or replace function public.gac_firearm_pending_ids() returns uuid[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(distinct firearm_item_id),'{}'::uuid[]) from public.gac_firearm_checkout_orders
 where status in ('authorized_pending_review','capture_processing','void_processing')
$$;
revoke all on function public.gac_firearm_pending_ids() from public;
grant execute on function public.gac_firearm_pending_ids() to anon, authenticated, service_role;
