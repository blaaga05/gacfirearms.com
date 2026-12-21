-- Owner-editable rank requirements (finished main collections for Regular, Dedicated, Veteran, GAC Legend).
-- rank_level now reads them, so the online bar, recognition wheel badges, My profile and rewards all follow the same numbers.
-- Missed-collection drop rules are unchanged.
begin;

alter table gac_private.reward_settings add column if not exists rank_thresholds integer[] not null default '{5,10,20,35}';
alter table gac_private.reward_settings drop constraint if exists reward_settings_rank_thresholds_check;
alter table gac_private.reward_settings add constraint reward_settings_rank_thresholds_check
 check(cardinality(rank_thresholds)=4 and rank_thresholds[1]>=2 and rank_thresholds[1]<rank_thresholds[2]
       and rank_thresholds[2]<rank_thresholds[3] and rank_thresholds[3]<rank_thresholds[4] and rank_thresholds[4]<=500);

create or replace function gac_private.rank_thresholds()
returns integer[] language sql stable security definer set search_path='' as $$
 select coalesce((select rank_thresholds from gac_private.reward_settings where singleton),'{5,10,20,35}'::integer[])
$$;

create or replace function gac_private.rank_level(p_played integer,p_missed integer)
returns integer language sql stable set search_path='' as $$
 select case
  when p_played>=t[4] and p_missed<10 then 4
  when p_played>=t[4] and p_missed<20 then 3
  when p_played>=t[4] then greatest(0,2-((p_missed-20)/5))
  when p_played>=t[3] and p_missed<10 then 3
  when p_played>=t[3] then greatest(0,2-((p_missed-10)/5))
  when p_played>=t[2] then greatest(0,2-(p_missed/5))
  when p_played>=t[1] then greatest(0,1-(p_missed/5))
  else 0
 end
 from (select gac_private.rank_thresholds() t) x
$$;

create or replace function public.gac_owner_reward_settings()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s gac_private.reward_settings;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into strict s from gac_private.reward_settings where singleton;
 return jsonb_build_object('enabled',s.enabled,'enabled_at',s.enabled_at,'rank_cents',s.rank_cents,'rank_thresholds',s.rank_thresholds,
  'streak_every',s.streak_every,'streak_cents',s.streak_cents,'expiry_months',s.expiry_months);
end $$;

drop function if exists public.gac_owner_save_reward_settings(integer[],integer,integer,integer);
create or replace function public.gac_owner_save_reward_settings(p_rank_cents integer[],p_rank_thresholds integer[],p_streak_every integer,p_streak_cents integer,p_expiry_months integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if cardinality(p_rank_cents)<>4 or not (0<all(p_rank_cents)) or not (100000>=all(p_rank_cents)) then raise exception 'Enter four rank amounts between $0.01 and $1,000';end if;
 if cardinality(p_rank_thresholds)<>4 or p_rank_thresholds[1]<2 or not (p_rank_thresholds[1]<p_rank_thresholds[2] and p_rank_thresholds[2]<p_rank_thresholds[3] and p_rank_thresholds[3]<p_rank_thresholds[4]) or p_rank_thresholds[4]>500 then
  raise exception 'Rank requirements must go up from rank to rank (Regular at least 2, GAC Legend at most 500)';
 end if;
 if p_streak_every not between 1 and 100 then raise exception 'Streak length must be 1 to 100 collections';end if;
 if p_streak_cents not between 1 and 100000 then raise exception 'Streak bonus must be $0.01 to $1,000';end if;
 if p_expiry_months not between 1 and 36 then raise exception 'Expiry must be 1 to 36 months';end if;
 update gac_private.reward_settings set rank_cents=p_rank_cents,rank_thresholds=p_rank_thresholds,streak_every=p_streak_every,streak_cents=p_streak_cents,
  expiry_months=p_expiry_months,updated_at=clock_timestamp() where singleton;
 return public.gac_owner_reward_settings();
end $$;

-- Adds the rank requirements and the member's finished-collection count for the progression track.
create or replace function public.gac_my_rewards()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();s gac_private.reward_settings;r record;pv gac_private.rank_preview;v_level integer:=0;v_run integer:=0;v_played integer:=0;v_open integer:=0;ladder jsonb:='[]'::jsonb;i integer;v_label text;
begin
 if v_uid is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 select * into strict s from gac_private.reward_settings where singleton;
 select * into r from gac_private.member_ranks(array[v_uid]);
 if found then v_level:=r.current_level;v_played:=r.groups_played;v_open:=r.groups_open;end if;
 select coalesce(run,0) into v_run from gac_private.master_streaks where user_id=v_uid;
 v_run:=coalesce(v_run,0);
 select * into pv from gac_private.rank_preview where user_id=v_uid;
 if found then v_level:=gac_private.rank_level(pv.groups_played,pv.missed);v_run:=pv.master_run;v_played:=pv.groups_played;v_open:=0;end if;
 for i in 1..4 loop
  select b.rank_label into v_label from gac_private.rank_badge(i,false) b;
  ladder:=ladder||jsonb_build_object('level',i,'label',v_label,'amount_cents',s.rank_cents[i],'threshold',s.rank_thresholds[i],
   'earned',exists(select 1 from gac_private.reward_credits c where c.user_id=v_uid and c.reward_key='rank:'||i),
   'reached',v_level>=i);
 end loop;
 return jsonb_build_object(
  'enabled',s.enabled,
  'balance_cents',gac_private.credit_balance(v_uid),
  'level',v_level,
  'played',v_played,
  'open',v_open,
  'ladder',ladder,
  'streak',jsonb_build_object('every',s.streak_every,'cents',s.streak_cents,'run',v_run,'is_legend',v_level>=4),
  'expiry_months',s.expiry_months,
  'credits',coalesce((select jsonb_agg(jsonb_build_object('label',x.label,'amount_cents',x.amount_cents,'remaining_cents',x.remaining_cents,
     'earned_at',x.earned_at,'expires_at',x.expires_at,
     'status',case when x.remaining_cents=0 then 'used' when x.expires_at<=clock_timestamp() then 'expired' else 'available' end)
    order by x.earned_at desc) from gac_private.credit_state(v_uid) x),'[]'::jsonb));
end $$;

revoke all on function gac_private.rank_thresholds() from public,anon,authenticated;
revoke all on function gac_private.rank_level(integer,integer) from public,anon,authenticated;
revoke all on function public.gac_owner_save_reward_settings(integer[],integer[],integer,integer,integer) from public,anon;
grant execute on function public.gac_owner_save_reward_settings(integer[],integer[],integer,integer,integer) to authenticated;
notify pgrst,'reload schema';
commit;
