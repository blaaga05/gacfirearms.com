-- Firearm detail page: extra listing fields the owner fills in per gun.
--  photo_paths        ordered listing photos (first one is the main photo; photo_path is kept in sync with it)
--  specs              capacity, action, finish, sights, weight, magazines (owner-entered text)
--  sale_price_cents   optional sale price; checkout charges the lower of price and sale price
--  restricted_states  two-letter states this gun will not ship to; checkout refuses buyers/dealers in them
alter table public.gac_firearm_inventory
  add column if not exists photo_paths text[] not null default '{}',
  add column if not exists specs jsonb not null default '{}'::jsonb,
  add column if not exists sale_price_cents integer,
  add column if not exists restricted_states text[] not null default '{}';
do $c$ begin
  if not exists (select 1 from pg_constraint where conname='gac_firearm_inventory_detail_checks') then
    alter table public.gac_firearm_inventory add constraint gac_firearm_inventory_detail_checks check (
      cardinality(photo_paths) <= 8 and jsonb_typeof(specs) = 'object' and (sale_price_cents is null or sale_price_cents > 0)
      and cardinality(restricted_states) <= 60);
  end if;
end $c$;
update public.gac_firearm_inventory set photo_paths = array[photo_path] where photo_path is not null and cardinality(photo_paths) = 0;

-- Shop catalog: existing columns unchanged, new ones appended.
create or replace view public.gac_firearm_catalog as
 select fastbound_item_id as id, manufacturer, model, caliber, firearm_type, condition, barrel_length, overall_length,
        price_cents, public_description, photo_path,
        photo_paths, specs, sale_price_cents, restricted_states, manufacturer_part_number, upc
   from public.gac_firearm_inventory i
  where published and is_available and price_cents is not null
    and not exists (select 1 from public.gac_firearm_checkout_orders o
                     where o.firearm_item_id = i.fastbound_item_id and o.status = 'captured');
revoke all on public.gac_firearm_catalog from anon, authenticated;
grant select on public.gac_firearm_catalog to anon, authenticated, service_role;

-- Checkout: charge the sale price when set, and refuse restricted states.
do $m$
declare d text; sig regprocedure := 'public.gac_begin_firearm_checkout_v3(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid,integer,boolean)'::regprocedure;
begin
  d := pg_get_functiondef(sig);
  if position('least(item.price_cents' in d) = 0 then
    if position('tax := round((item.price_cents +' in d) = 0 or position('total := item.price_cents+shipping+tax;' in d) = 0
       or position('item.fastbound_item_id,concat_ws('' '',item.manufacturer,item.model,item.caliber),item.price_cents,' in d) = 0 then
      raise exception 'begin_v3 shape changed';
    end if;
    d := replace(d, 'tax := round((item.price_cents +', 'tax := round((least(item.price_cents,item.sale_price_cents) +');
    d := replace(d, 'total := item.price_cents+shipping+tax;', 'total := least(item.price_cents,item.sale_price_cents)+shipping+tax;');
    d := replace(d, 'item.fastbound_item_id,concat_ws('' '',item.manufacturer,item.model,item.caliber),item.price_cents,',
                    'item.fastbound_item_id,concat_ws('' '',item.manufacturer,item.model,item.caliber),least(item.price_cents,item.sale_price_cents),');
    d := replace(d, ' if p_tax_rate_bps is null or p_tax_rate_bps < 0',
      ' if p_residence_state = any (item.restricted_states) then raise exception ''This firearm cannot be sold to residents of %'', p_residence_state; end if;
 if p_transfer_method=''destination_ffl'' and f_state = any (item.restricted_states) then raise exception ''This firearm cannot be shipped to %'', f_state; end if;
 if p_tax_rate_bps is null or p_tax_rate_bps < 0');
    execute d;
  end if;

  d := pg_get_functiondef('public.gac_firearm_checkout_item(uuid)'::regprocedure);
  if position('''regular_price_cents''' in d) = 0 then
    if position('''price_cents'',i.price_cents,' in d) = 0 then raise exception 'checkout_item shape changed'; end if;
    d := replace(d, '''price_cents'',i.price_cents,',
      '''price_cents'',least(i.price_cents,i.sale_price_cents),''regular_price_cents'',i.price_cents,''restricted_states'',to_jsonb(i.restricted_states),');
    execute d;
  end if;
end $m$;
