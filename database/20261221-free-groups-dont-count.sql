-- Free groups never count toward ranks, misses or the GAC Legend streak, the same as minis and test groups.
-- A group is free when its spots cost $0 or its name has the word "free" in it.
-- Only free groups created from Dec 21, 2026 (Eastern) on are left out: earlier free groups keep counting, so nobody loses progress.
-- member_ranks now uses the same shared definition as the rewards code.
begin;
create or replace function gac_private.is_main_collection(c public.gac_collections)
returns boolean language sql immutable set search_path='' as $$
 select not c.is_test
  and c.callsign !~* '(^|[^[:alnum:]])mini([^[:alnum:]]|$)'
  and (c.created_at < '2026-12-21 05:00:00+00'::timestamptz
       or (c.price_cents>0 and c.callsign !~* '(^|[^[:alnum:]])free([^[:alnum:]]|$)'))
$$;
revoke all on function gac_private.is_main_collection(public.gac_collections) from public,anon,authenticated;

create or replace function gac_private.member_ranks(p_user_ids uuid[])
 returns table(user_id uuid, groups_played integer, groups_open integer, missed_regular_groups integer, first_mission boolean, current_level integer)
 language sql stable security definer set search_path to '' as $function$
 with settings as (
  select tracking_started_at from gac_private.member_badge_settings where singleton
 ),
 members as (
  select p.user_id,p.created_at from public.gac_profiles p where p.user_id=any(p_user_ids)
 ),
 regular as (
  select c.id,c.created_at,c.state from public.gac_collections c
  where gac_private.is_main_collection(c)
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
$function$;
notify pgrst,'reload schema';
commit;
