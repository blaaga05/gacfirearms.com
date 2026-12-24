-- Minis can name the main group they feed, and can be limited to that main group's paying members.
-- Eligible = holds at least one number in the main group from a paid (or partly refunded) order that was
-- not a complimentary assignment. Owner tools, open payment requests and server jobs are not blocked.
alter table public.gac_collections
  add column if not exists main_group_id uuid references public.gac_collections(id) on delete set null,
  add column if not exists main_members_only boolean not null default false;

do $$ begin
  if not exists(select 1 from pg_constraint where conname='gac_collections_main_group_not_self') then
    alter table public.gac_collections add constraint gac_collections_main_group_not_self check (main_group_id is null or main_group_id<>id);
  end if;
  if not exists(select 1 from pg_constraint where conname='gac_collections_members_only_needs_main') then
    alter table public.gac_collections add constraint gac_collections_members_only_needs_main check (not main_members_only or main_group_id is not null);
  end if;
end $$;

create or replace function gac_private.mini_access_ok(p_collection uuid, p_user uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select case
    when c.main_members_only is not true or c.main_group_id is null then true
    else exists(
      select 1 from public.gac_numbers n join public.gac_orders o on o.id=n.order_id
      where n.collection_id=c.main_group_id and n.user_id=p_user
        and o.payment_status in ('paid','partially_refunded')
        and coalesce(o.assignment_kind,'')<>'complimentary')
  end
  from public.gac_collections c where c.id=p_collection
$$;
revoke all on function gac_private.mini_access_ok(uuid,uuid) from public, anon, authenticated;

create or replace function gac_private.enforce_mini_main_members_only()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null or public.gac_is_owner() then return new; end if;
  if coalesce(gac_private.mini_access_ok(new.collection_id,new.user_id),true) then return new; end if;
  if exists(select 1 from gac_private.payment_requests r
            where r.member_id=new.user_id and r.collection_id=new.collection_id and r.status in ('open','review')) then
    return new;
  end if;
  raise exception 'This mini is for main group members only. Pick a paid number in its main group first.' using errcode='42501';
end $$;

drop trigger if exists gac_enforce_mini_main_members_only on gac_private.number_holds;
create trigger gac_enforce_mini_main_members_only before insert on gac_private.number_holds
  for each row execute function gac_private.enforce_mini_main_members_only();

-- Which members-only minis the signed-in member may join (owner: all of them).
create or replace function public.gac_my_mini_access()
returns uuid[] language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(c.id),'{}') from public.gac_collections c
  where c.main_members_only and auth.uid() is not null
    and (public.gac_is_owner() or gac_private.mini_access_ok(c.id,auth.uid()))
$$;
revoke all on function public.gac_my_mini_access() from public, anon;
grant execute on function public.gac_my_mini_access() to authenticated;
