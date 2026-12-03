begin;

alter table public.gac_collections
  add column if not exists free_spots_per_member integer;

alter table public.gac_collections
  drop constraint if exists gac_collections_free_spots_per_member_check;

alter table public.gac_collections
  add constraint gac_collections_free_spots_per_member_check
  check (free_spots_per_member is null or free_spots_per_member between 1 and 200);

create table if not exists gac_private.free_number_unassignments (
  id uuid primary key default extensions.gen_random_uuid(),
  collection_id uuid not null references public.gac_collections(id),
  edition_number integer not null,
  order_id uuid not null references public.gac_orders(id),
  member_id uuid not null references public.gac_profiles(user_id),
  callsign_at_unassign text not null,
  reason text not null check (length(trim(reason)) between 1 and 500),
  actor uuid not null references auth.users(id),
  created_at timestamptz not null default clock_timestamp()
);
alter table gac_private.free_number_unassignments enable row level security;
revoke all on gac_private.free_number_unassignments from public, anon, authenticated;

create or replace function gac_private.enforce_free_spot_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  collection_price integer;
  max_spots integer;
  already_assigned integer;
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
    select count(*) into already_assigned
      from public.gac_numbers n
      where n.collection_id = new.collection_id and n.user_id = new.user_id;
    if already_assigned >= max_spots then
      raise exception 'This free collection allows % spot(s) per member. This member already has % assigned.',
        max_spots, already_assigned;
    end if;
  end if;
  return new;
end
$function$;
revoke all on function gac_private.enforce_free_spot_limit() from public, anon, authenticated;
drop trigger if exists gac_enforce_free_spot_limit on public.gac_numbers;
create trigger gac_enforce_free_spot_limit
before insert on public.gac_numbers
for each row execute function gac_private.enforce_free_spot_limit();

create or replace function public.gac_owner_unassign_free_number(
  p_collection uuid,
  p_number integer,
  p_reason text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  c public.gac_collections;
  n public.gac_numbers;
  o public.gac_orders;
begin
  if auth.uid() is null or not public.gac_is_owner() then
    raise exception 'Owner access required' using errcode='42501';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 1 and 500 then
    raise exception 'Enter a reason for unassigning this free number';
  end if;
  select * into strict c from public.gac_collections where id=p_collection for update;
  if c.price_cents <> 0 or c.is_test or c.archived_at is not null or c.state not in ('open','closed')
     or c.recognition_at <= clock_timestamp()
     or exists(select 1 from public.gac_recognitions r where r.collection_id=c.id)
     or exists(select 1 from gac_private.recognition_entries e where e.collection_id=c.id) then
    raise exception 'Free numbers can only be unassigned before recognition begins';
  end if;
  select * into strict n from public.gac_numbers
    where collection_id=p_collection and edition_number=p_number for update;
  select * into strict o from public.gac_orders where id=n.order_id;
  if o.collection_id<>p_collection or o.amount_cents<>0 or o.assignment_kind is distinct from 'complimentary' then
    raise exception 'Only complimentary numbers in a free collection can be unassigned here';
  end if;
  insert into gac_private.free_number_unassignments(
    collection_id,edition_number,order_id,member_id,callsign_at_unassign,reason,actor
  ) values (
    p_collection,p_number,o.id,n.user_id,n.callsign_at_purchase,trim(p_reason),auth.uid()
  );
  delete from public.gac_numbers where collection_id=p_collection and edition_number=p_number;
  delete from gac_private.number_holds where collection_id=p_collection and edition_number=p_number;
  update public.gac_orders set numbers_released_at=clock_timestamp()
    where id=o.id and not exists(select 1 from public.gac_numbers x where x.order_id=o.id);
  return true;
end
$function$;
revoke all on function public.gac_owner_unassign_free_number(uuid,integer,text) from public, anon;
grant execute on function public.gac_owner_unassign_free_number(uuid,integer,text) to authenticated;

notify pgrst, 'reload schema';
commit;
