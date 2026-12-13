-- A buyer who leaves card entry and comes back (same email, any device) is no longer blocked by their own unfinished
-- attempt. Unfinished card-entry holds last 20 minutes instead of 45. The item page only reports "busy" when a card has
-- actually been authorized; the start step still refuses a second buyer while someone else is mid card entry.
do $m$
declare d text;
begin
  d := pg_get_functiondef('public.gac_begin_firearm_checkout_v2(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid)'::regprocedure);
  if position('if exists (select 1 from public.gac_firearm_checkout_orders o where o.firearm_item_id=item.fastbound_item_id' in d)=0 then raise exception 'begin_v2 shape changed'; end if;
  d := replace(d,'if exists (select 1 from public.gac_firearm_checkout_orders o where o.firearm_item_id=item.fastbound_item_id',
   'update public.gac_firearm_checkout_orders set status=''expired'',updated_at=now(),resolved_at=now(),resolution_note=''Buyer restarted checkout'' where firearm_item_id=item.fastbound_item_id and status=''pending_authorization'' and lower(buyer_email)=lower(trim(p_buyer_email));
 if exists (select 1 from public.gac_firearm_checkout_orders o where o.firearm_item_id=item.fastbound_item_id');
  d := replace(d,'interval ''45 minutes''','interval ''20 minutes''');
  execute d;

  d := pg_get_functiondef('public.gac_firearm_checkout_item(uuid)'::regprocedure);
  if position(' or (o.status=''pending_authorization'' and o.created_at>now()-interval ''45 minutes'')' in d)=0 then raise exception 'item shape changed'; end if;
  d := replace(d,' or (o.status=''pending_authorization'' and o.created_at>now()-interval ''45 minutes'')','');
  execute d;

  d := pg_get_functiondef('public.gac_expire_firearm_checkouts()'::regprocedure);
  d := replace(d,'interval ''45 minutes''','interval ''20 minutes''');
  execute d;
end $m$;
