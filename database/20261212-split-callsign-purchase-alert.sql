-- Separate on/off switch for callsign purchase alerts ('owner_callsign_purchase').
-- Merchandise orders and firearm checkouts stay together under 'owner_order' and both read "New order".
create or replace function public.gac_push_notification_enabled(p_type text)
returns boolean language plpgsql stable security definer set search_path to '' as $f$
declare result boolean;
begin
  if (select auth.jwt()->>'role') is distinct from 'service_role' then
    raise exception 'Service access required' using errcode='42501';
  end if;
  if p_type is null or p_type not in
    ('collection_full','owner_message','owner_order','owner_callsign_purchase','owner_signup','member_recognition','recognition_reminder','all_members','member_direct') then
    raise exception 'Unknown notification type';
  end if;
  select coalesce((enabled->>p_type)::boolean,true) into result
  from gac_private.push_notification_settings where singleton;
  return coalesce(result,true);
end
$f$;

create or replace function public.gac_owner_set_notification_enabled(p_type text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare result jsonb;
begin
  if auth.uid() is null or not public.gac_is_owner() then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if p_type is null or p_type not in
    ('collection_full','owner_message','owner_order','owner_callsign_purchase','owner_signup','member_recognition','recognition_reminder','all_members','member_direct')
    or p_enabled is null then
    raise exception 'Choose a valid notification type and setting';
  end if;
  update gac_private.push_notification_settings
  set enabled=jsonb_set(enabled,array[p_type],to_jsonb(p_enabled),true),
      updated_at=clock_timestamp(),updated_by=auth.uid()
  where singleton returning enabled into result;
  return result;
end
$f$;

-- A callsign purchase alert inherits the old combined switch until you change it.
update gac_private.push_notification_settings
set enabled = case when enabled ? 'owner_order' and not enabled ? 'owner_callsign_purchase'
                   then jsonb_set(enabled,'{owner_callsign_purchase}',enabled->'owner_order') else enabled end
where singleton;

-- Wording: merchandise and firearm checkout alerts both read "New order" (only if still the old default title).
update gac_private.push_notification_settings
set templates = jsonb_set(jsonb_set(templates,'{owner_order_merch_order,title}','"New order"'),'{owner_order_firearm_checkout,title}','"New order"')
where singleton
  and templates #>> '{owner_order_merch_order,title}' = 'New merchandise order'
  and templates #>> '{owner_order_firearm_checkout,title}' = 'Firearm order ready for review';
