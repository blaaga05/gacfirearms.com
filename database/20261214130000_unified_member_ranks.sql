-- One rank rule set for the whole site (online bar, recognition wheel and the member's logo vault).
-- Rules (the online-bar rules): counts finished collections only, never test collections or minis.
--   First Mission = joined exactly one collection
--   Regular 5+, Dedicated 10+, Veteran 20+, GAC Legend 35+ finished collections
--   A streak of missed regular collections (since the member's last one) lowers the rank:
--   Legend/Veteran drop after 10 misses, lower ranks after 5, then one step per 5 more.
begin;

create or replace function gac_private.rank_level(p_played integer,p_missed integer)
returns integer language sql immutable set search_path='' as $$
 select case
  when p_played>=35 and p_missed<10 then 4
  when p_played>=35 and p_missed<20 then 3
  when p_played>=35 then greatest(0,2-((p_missed-20)/5))
  when p_played>=20 and p_missed<10 then 3
  when p_played>=20 then greatest(0,2-((p_missed-10)/5))
  when p_played>=10 then greatest(0,2-(p_missed/5))
  when p_played>=5 then greatest(0,1-(p_missed/5))
  else 0
 end
$$;

create or replace function gac_private.rank_badge(p_level integer,p_first boolean)
returns table(rank_key text,rank_label text) language sql immutable set search_path='' as $$
 select case when p_first then 'first_mission' when p_level=1 then 'regular' when p_level=2 then 'dedicated'
             when p_level=3 then 'veteran' when p_level>=4 then 'gac_legend' end,
        case when p_first then 'First Mission' when p_level=1 then 'Regular' when p_level=2 then 'Dedicated'
             when p_level=3 then 'Veteran' when p_level>=4 then 'GAC Legend' end
$$;

create or replace function gac_private.member_ranks(p_user_ids uuid[])
returns table(user_id uuid,groups_played integer,groups_open integer,missed_regular_groups integer,first_mission boolean,current_level integer)
language sql stable security definer set search_path='' as $$
 with settings as (
  select tracking_started_at from gac_private.member_badge_settings where singleton
 ),
 members as (
  select p.user_id,p.created_at from public.gac_profiles p where p.user_id=any(p_user_ids)
 ),
 regular as (
  select c.id,c.created_at,c.state from public.gac_collections c
  where not c.is_test and c.callsign !~* '(^|[^[:alnum:]])mini([^[:alnum:]]|$)'
 ),
 joined as (
  select m.user_id,
         count(distinct r.id) filter(where r.state in ('closed','recognized'))::integer as played,
         count(distinct r.id) filter(where r.state='open')::integer as open_now
  from members m
  left join public.gac_numbers n on n.user_id=m.user_id
  left join regular r on r.id=n.collection_id
  group by m.user_id
 ),
 completed as (
  select m.user_id,r.id,r.created_at,
         exists(select 1 from public.gac_numbers n where n.user_id=m.user_id and n.collection_id=r.id) as participated
  from members m
  cross join settings s
  join regular r on r.created_at>=greatest(s.tracking_started_at,m.created_at)
  where r.state in ('closed','recognized')
 ),
 ordered as (
  select g.*,
         sum(case when g.participated then 1 else 0 end)
           over(partition by g.user_id order by g.created_at desc,g.id desc
                rows between unbounded preceding and current row) as played_seen
  from completed g
 ),
 streaks as (
  select o.user_id,count(*) filter(where not o.participated and o.played_seen=0)::integer as missed
  from ordered o group by o.user_id
 )
 select j.user_id,j.played,j.open_now,coalesce(s.missed,0),
        (j.played+j.open_now)=1,
        gac_private.rank_level(j.played,coalesce(s.missed,0))
 from joined j left join streaks s on s.user_id=j.user_id
$$;

create or replace function public.gac_online_members()
returns table(callsign text,is_owner boolean,badge_key text,badge_label text)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
 if auth.uid() is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 return query
 with online as (
  select p.user_id,p.callsign as cs,
         exists(select 1 from gac_private.owners o where o.user_id=p.user_id) as owner_flag
  from public.gac_profiles p
  where p.status='active'
    and exists(select 1 from gac_private.member_presence h
               where h.user_id=p.user_id and h.seen_at>clock_timestamp()-interval '90 seconds')
 )
 select o.cs,o.owner_flag,b.rank_key,b.rank_label
 from online o
 left join gac_private.member_ranks((select array_agg(x.user_id) from online x)) r on r.user_id=o.user_id
 cross join lateral gac_private.rank_badge(coalesce(r.current_level,0),coalesce(r.first_mission,false)) b
 order by o.cs;
end
$$;

create or replace function public.gac_recognition_member_badges(p_collection_id uuid)
returns table(callsign text,is_owner boolean,badge_key text,badge_label text)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
 if auth.uid() is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 if not exists(select 1 from public.gac_collections c where c.id=p_collection_id and not c.is_test) then
  return;
 end if;
 return query
 with collection_members as (
  select p.user_id,p.callsign as cs,
         exists(select 1 from gac_private.owners o where o.user_id=p.user_id) as owner_flag
  from public.gac_profiles p
  where p.status='active'
    and exists(select 1 from public.gac_numbers n where n.collection_id=p_collection_id and n.user_id=p.user_id)
 )
 select m.cs,m.owner_flag,b.rank_key,b.rank_label
 from collection_members m
 left join gac_private.member_ranks((select array_agg(x.user_id) from collection_members x)) r on r.user_id=m.user_id
 cross join lateral gac_private.rank_badge(coalesce(r.current_level,0),coalesce(r.first_mission,false)) b
 order by m.cs;
end
$$;

-- The signed-in member's own rank, for the logo vault.
-- next_needed: finished collections still needed for next_label (open ones the member joined count once they close).
-- misses_left: regular collections the member can miss in a row before dropping a rank (null when no rank to lose).
create or replace function public.gac_my_rank()
returns table(badge_key text,badge_label text,groups_played integer,groups_open integer,
              next_label text,next_needed integer,misses_left integer)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare
 v_uid uuid:=auth.uid();
 r record;
 v_next integer;
 v_miss integer;
begin
 if v_uid is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 select * into r from gac_private.member_ranks(array[v_uid]);
 if not found then return; end if;
 select min(n) into v_next from generate_series(1,40) n
  where gac_private.rank_level(r.groups_played+n,0)>r.current_level;
 if r.current_level>0 then
  select min(k) into v_miss from generate_series(1,40) k
   where gac_private.rank_level(r.groups_played,r.missed_regular_groups+k)<r.current_level;
 end if;
 return query
 select b.rank_key,b.rank_label,r.groups_played,r.groups_open,
        nb.rank_label,v_next,v_miss
 from gac_private.rank_badge(r.current_level,r.first_mission) b
 left join lateral gac_private.rank_badge(gac_private.rank_level(r.groups_played+v_next,0),false) nb on v_next is not null;
end
$$;

revoke all on function gac_private.rank_level(integer,integer) from public,anon,authenticated;
revoke all on function gac_private.rank_badge(integer,boolean) from public,anon,authenticated;
revoke all on function gac_private.member_ranks(uuid[]) from public,anon,authenticated;
revoke all on function public.gac_online_members() from public,anon;
grant execute on function public.gac_online_members() to authenticated;
revoke all on function public.gac_recognition_member_badges(uuid) from public,anon;
grant execute on function public.gac_recognition_member_badges(uuid) to authenticated;
revoke all on function public.gac_my_rank() from public,anon;
grant execute on function public.gac_my_rank() to authenticated;
notify pgrst,'reload schema';
commit;
