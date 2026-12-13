-- NFA items use the same hold/verify/approve flow as firearms, and sales tax is computed
-- by the server from the destination (out of state = none, Georgia = from the address).
-- v3 is built from the live v2 definition so earlier fixes (same-buyer hold, 20 minutes) are kept.
do $$
declare d text; o text;
begin
  select pg_get_functiondef('public.gac_begin_firearm_checkout_v2(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid)'::regprocedure) into d;
  o := d;
  d := replace(d, 'gac_begin_firearm_checkout_v2', 'gac_begin_firearm_checkout_v3');
  d := regexp_replace(d, 'p_buyer_user_id uuid DEFAULT NULL::uuid\)', 'p_buyer_user_id uuid DEFAULT NULL::uuid, p_tax_rate_bps integer DEFAULT 0, p_tax_ship boolean DEFAULT false)');
  d := regexp_replace(d, E'\\s*if item\\.item_class=''sot_nfa'' then raise exception ''[^'']*''; end if;', '');
  d := regexp_replace(d, E'rate := \\(select x from jsonb_array_elements.*?\\n\\s*if rate is null then raise exception ''[^'']*''; end if;', 'if p_tax_rate_bps is null or p_tax_rate_bps < 0 or p_tax_rate_bps > 2500 then raise exception ''Invalid tax rate''; end if;', 'n');
  d := regexp_replace(d, E'tax := round\\(.*?\\)::integer;', 'tax := round((item.price_cents + case when coalesce(p_tax_ship,false) then shipping else 0 end) * coalesce(p_tax_rate_bps,0)::numeric / 10000)::integer;', 'n');
  if d = o or d like '%sot_nfa%' or d like '%if rate is null%' or d not like '%p_tax_ship boolean%' or d not like '%coalesce(p_tax_rate_bps,0)%' then
    raise exception 'v2 definition did not match the expected shape; nothing was changed';
  end if;
  execute d;
end $$;
revoke all on function public.gac_begin_firearm_checkout_v3(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid,integer,boolean) from public, anon, authenticated;
grant execute on function public.gac_begin_firearm_checkout_v3(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid,integer,boolean) to service_role;

-- Opening checkout no longer needs a list of tax destinations.
do $$
declare d text;
begin
  select pg_get_functiondef('public.gac_owner_set_firearm_checkout(boolean,integer)'::regprocedure) into d;
  d := regexp_replace(d, E'\\s*if p_enabled and \\(select jsonb_array_length\\(tax_rates\\).*?end if;', '');
  if d like '%jsonb_array_length(tax_rates)%' then raise exception 'set_firearm_checkout did not match; nothing changed'; end if;
  execute d;
end $$;
