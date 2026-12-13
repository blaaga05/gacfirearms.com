-- Keep a firearm listed with a "Pending sale" button while a checkout is open, instead of hiding it.
--  * Card entry in progress (pending_authorization, under 20 minutes) -> Pending sale; button returns after 20 minutes.
--  * Card held and awaiting owner review (and capture/void in progress) -> Pending sale until the owner decides.
--  * Captured (sold) -> removed from the shop. Declined/cancelled/expired -> back to Checkout.
create or replace function public.gac_firearm_pending_ids() returns uuid[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(distinct firearm_item_id),'{}'::uuid[]) from public.gac_firearm_checkout_orders
 where status in ('authorized_pending_review','capture_processing','void_processing')
    or (status = 'pending_authorization' and created_at > now() - interval '20 minutes')
$$;
revoke all on function public.gac_firearm_pending_ids() from public;
grant execute on function public.gac_firearm_pending_ids() to anon, authenticated, service_role;

create or replace view public.gac_firearm_catalog as
 select fastbound_item_id as id, manufacturer, model, caliber, firearm_type, condition, barrel_length, overall_length,
        price_cents, public_description, photo_path
   from public.gac_firearm_inventory i
  where published and is_available and price_cents is not null
    and not exists (select 1 from public.gac_firearm_checkout_orders o
                     where o.firearm_item_id = i.fastbound_item_id and o.status = 'captured');
revoke all on public.gac_firearm_catalog from anon, authenticated;
grant select on public.gac_firearm_catalog to anon, authenticated, service_role;
