-- Firearm order shipment tracking (carrier / tracking number / shipped / delivered). Records what the owner enters only.
alter table public.gac_firearm_checkout_orders
  add column if not exists carrier text,
  add column if not exists tracking_number text,
  add column if not exists tracking_url text,
  add column if not exists shipment_status text not null default 'not_shipped',
  add column if not exists shipped_at timestamptz,
  add column if not exists delivered_at timestamptz;
alter table public.gac_firearm_checkout_orders drop constraint if exists gac_fco_shipment_status_check;
alter table public.gac_firearm_checkout_orders add constraint gac_fco_shipment_status_check check (shipment_status in ('not_shipped','shipped','delivered'));

create or replace function public.gac_owner_firearm_checkout_orders()
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
   select id, invoice_number, firearm_name, firearm_price_cents, shipping_cents, tax_cents, total_cents, status, transfer_method,
          buyer_name, buyer_email, buyer_phone, residence_state, tax_state, tax_jurisdiction,
          destination_ffl_number, destination_ffl_name, destination_ffl_city, destination_ffl_state, destination_ffl_phone, destination_ffl_email,
          ffl_lookup_found, ffl_review_status, ffl_state_matches_residence, attention_note, authorization_expires_at, created_at, resolved_at, resolution_note,
          carrier, tracking_number, tracking_url, shipment_status, shipped_at, delivered_at
   from public.gac_firearm_checkout_orders where status <> 'expired' order by created_at desc limit 100) x), '[]'::jsonb);
end $f$;

create or replace function public.gac_owner_set_firearm_shipment(p_order uuid, p_carrier text, p_tracking text, p_url text, p_status text)
returns void language plpgsql security definer set search_path to '' as $f$
declare s text; o public.gac_firearm_checkout_orders;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 if p_status not in ('not_shipped','shipped','delivered') then raise exception 'Invalid shipment status'; end if;
 if p_url is not null and p_url <> '' and p_url !~* '^https://' then raise exception 'Tracking link must start with https://'; end if;
 select * into o from public.gac_firearm_checkout_orders where id=p_order for update;
 if not found then raise exception 'Order not found'; end if;
 if o.status <> 'captured' then raise exception 'Only approved and charged orders can be marked shipped'; end if;
 update public.gac_firearm_checkout_orders set
   carrier=nullif(left(trim(p_carrier),40),''), tracking_number=nullif(left(trim(p_tracking),120),''), tracking_url=nullif(left(trim(p_url),1000),''),
   shipment_status=p_status,
   shipped_at=case when p_status in ('shipped','delivered') then coalesce(shipped_at,now()) else null end,
   delivered_at=case when p_status='delivered' then coalesce(delivered_at,now()) else null end
 where id=p_order;
end $f$;
revoke all on function public.gac_owner_set_firearm_shipment(uuid,text,text,text,text) from public, anon;
grant execute on function public.gac_owner_set_firearm_shipment(uuid,text,text,text,text) to authenticated;
