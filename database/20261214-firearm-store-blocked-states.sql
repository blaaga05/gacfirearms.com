-- Store-wide "do not ship" list for firearms.
--  blocked_states (on the pricing singleton) applies to every listing. A listing's own
--  restricted_states are added on top. Catalog, checkout item and checkout all use the
--  combined list, so the store-wide list cannot be bypassed by a listing.
alter table public.gac_firearm_checkout_pricing
  add column if not exists blocked_states text[];
update public.gac_firearm_checkout_pricing
   set blocked_states = array['CA','CO','CT','DC','DE','HI','IL','MA','MD','NJ','NY','OR','RI','VA','WA']
 where blocked_states is null;
alter table public.gac_firearm_checkout_pricing
  alter column blocked_states set default '{}', alter column blocked_states set not null;
do $c$ begin
  if not exists (select 1 from pg_constraint where conname='gac_firearm_checkout_pricing_blocked_states_check') then
    alter table public.gac_firearm_checkout_pricing add constraint gac_firearm_checkout_pricing_blocked_states_check
      check (cardinality(blocked_states) <= 60);
  end if;
end $c$;

-- Listing states + store-wide states, de-duplicated and sorted.
create or replace function public.gac_firearm_ship_block(p_states text[])
returns text[] language sql stable security definer set search_path = '' as $f$
  select coalesce(array(select distinct s from unnest(coalesce(p_states,'{}'::text[]) ||
    coalesce((select blocked_states from public.gac_firearm_checkout_pricing where singleton), '{}'::text[])) s
    where s is not null order by s), '{}'::text[])
$f$;
revoke all on function public.gac_firearm_ship_block(text[]) from public;
grant execute on function public.gac_firearm_ship_block(text[]) to anon, authenticated, service_role;

do $m$
declare d text;
  sig regprocedure := 'public.gac_begin_firearm_checkout_v3(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid,integer,boolean)'::regprocedure;
begin
  -- Checkout: refuse states on the combined list.
  d := pg_get_functiondef(sig);
  if position('gac_firearm_ship_block' in d) = 0 then
    if (length(d) - length(replace(d, 'any (item.restricted_states)', ''))) / length('any (item.restricted_states)') <> 2 then
      raise exception 'begin_v3 shape changed';
    end if;
    d := replace(d, 'any (item.restricted_states)', 'any (public.gac_firearm_ship_block(item.restricted_states))');
    execute d;
  end if;

  -- Checkout page item data.
  d := pg_get_functiondef('public.gac_firearm_checkout_item(uuid)'::regprocedure);
  if position('gac_firearm_ship_block' in d) = 0 then
    if position('to_jsonb(i.restricted_states)' in d) = 0 then raise exception 'checkout_item shape changed'; end if;
    d := replace(d, 'to_jsonb(i.restricted_states)', 'to_jsonb(public.gac_firearm_ship_block(i.restricted_states))');
    execute d;
  end if;

  -- Shop catalog / listing page.
  d := pg_get_viewdef('public.gac_firearm_catalog'::regclass);
  if position('gac_firearm_ship_block' in d) = 0 then
    if position(E'\n    restricted_states,' in d) = 0 then raise exception 'catalog view shape changed'; end if;
    d := replace(d, E'\n    restricted_states,', E'\n    public.gac_firearm_ship_block(restricted_states) AS restricted_states,');
    execute 'create or replace view public.gac_firearm_catalog as ' || d;
  end if;
end $m$;
