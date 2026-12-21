-- GAC Legend streak counts main collections the member JOINS while at GAC Legend.
-- Missing one resets the streak to 0 (the rank itself still follows the normal miss rules).
begin;
create or replace function gac_private.award_collection_rewards(p_collection uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s gac_private.reward_settings;r record;lvl integer;st gac_private.master_streaks;v_run integer;v_label text;v_joined boolean;
begin
 select * into strict s from gac_private.reward_settings where singleton;
 if not s.enabled then return;end if;
 for r in select * from gac_private.member_ranks(array(
   select p.user_id from public.gac_profiles p where p.status='active'
   and not exists(select 1 from gac_private.owners o where o.user_id=p.user_id))) loop
  for lvl in 1..least(4,r.current_level) loop
   select b.rank_label into v_label from gac_private.rank_badge(lvl,false) b;
   perform gac_private.grant_reward(r.user_id,'rank:'||lvl,v_label||' rank reward',s.rank_cents[lvl],'auto',p_collection,'You reached '||v_label||'.');
  end loop;
  select * into st from gac_private.master_streaks where user_id=r.user_id for update;
  if found and st.last_collection_id=p_collection then continue;end if;
  v_joined:=exists(select 1 from public.gac_numbers n where n.user_id=r.user_id and n.collection_id=p_collection);
  v_run:=case when r.current_level>=4 and v_joined then coalesce(st.run,0)+1 else 0 end;
  insert into gac_private.master_streaks(user_id,run,last_collection_id,updated_at) values(r.user_id,v_run,p_collection,clock_timestamp())
  on conflict(user_id) do update set run=excluded.run,last_collection_id=excluded.last_collection_id,updated_at=excluded.updated_at;
  if v_run>0 and v_run%s.streak_every=0 then
   perform gac_private.grant_reward(r.user_id,'streak:'||p_collection,'GAC Legend streak · '||v_run||' in a row',s.streak_cents,'auto',p_collection,
    'You joined '||v_run||' collections in a row at GAC Legend.');
  end if;
 end loop;
end $$;
revoke all on function gac_private.award_collection_rewards(uuid) from public,anon,authenticated;

-- History replay: the current run counts only collections joined while at GAC Legend.
create or replace function gac_private.reward_history()
returns table(user_id uuid,peak_level integer,current_level integer,master_run integer,last_collection uuid)
language sql stable security definer set search_path='' as $$
 with settings as (select tracking_started_at from gac_private.member_badge_settings where singleton),
 regular as (
  select c.id,c.created_at from public.gac_collections c
  where gac_private.is_main_collection(c) and c.state in ('closed','recognized')),
 members as (select p.user_id,p.created_at from public.gac_profiles p
  where p.status='active' and not exists(select 1 from gac_private.owners o where o.user_id=p.user_id)),
 grid as (
  select m.user_id,r.id,r.created_at,
   exists(select 1 from public.gac_numbers n where n.user_id=m.user_id and n.collection_id=r.id) part,
   r.created_at>=greatest(s.tracking_started_at,m.created_at) tracked
  from members m cross join regular r cross join settings s),
 cum as (
  select g.*,
   sum(case when part then 1 else 0 end) over(partition by user_id order by created_at,id rows between unbounded preceding and current row) played
  from grid g),
 seg as (select c.*,sum(case when part then 1 else 0 end) over(partition by user_id order by created_at,id) grp from cum c),
 miss as (select s.*,count(*) filter(where not part and tracked) over(partition by user_id,grp order by created_at,id rows between unbounded preceding and current row) missed from seg s),
 lvl as (select m.*,gac_private.rank_level(played::integer,missed::integer) lv from miss m),
 brk as (select l.*,sum(case when lv<4 or not part then 1 else 0 end) over(partition by user_id order by created_at,id) b from lvl l),
 last_b as (select distinct on (user_id) user_id,b from brk order by user_id,created_at desc,id desc)
 select l.user_id,max(l.lv)::integer,
  (array_agg(l.lv order by l.created_at desc,l.id desc))[1]::integer,
  (select count(*) from brk x join last_b y on y.user_id=x.user_id and y.b=x.b where x.user_id=l.user_id and x.lv=4 and x.part)::integer,
  (array_agg(l.id order by l.created_at desc,l.id desc))[1]
 from lvl l group by l.user_id
$$;
revoke all on function gac_private.reward_history() from public,anon,authenticated;
commit;
