create or replace function gac_private.enforce_free_spot_hold_limit()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  collection_price integer;
  max_spots integer;
  assigned_count integer;
  active_hold_count integer;
begin
  select c.price_cents, c.free_spots_per_member
    into collection_price, max_spots
    from public.gac_collections c
    where c.id = new.collection_id
    for update;
  if not found then
    raise exception 'Collection not found';
  end if;
  if collection_price = 0 and max_spots is not null then
    select count(*) into assigned_count
      from public.gac_numbers n
      where n.collection_id = new.collection_id and n.user_id = new.user_id;
    select count(*) into active_hold_count
      from gac_private.number_holds h
      where h.collection_id = new.collection_id
        and h.user_id = new.user_id
        and h.expires_at > clock_timestamp();
    if assigned_count + active_hold_count >= max_spots then
      raise exception 'This free collection allows % spot(s) per member. You already have % assigned or held.',
        max_spots, assigned_count + active_hold_count;
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists gac_enforce_free_spot_hold_limit on gac_private.number_holds;
create trigger gac_enforce_free_spot_hold_limit
before insert on gac_private.number_holds
for each row execute function gac_private.enforce_free_spot_hold_limit();
