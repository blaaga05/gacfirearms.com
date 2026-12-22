-- Owner's Rewards tab: member counts per rank, credit outstanding and credit expiring within 7 days.
begin;
create or replace function public.gac_owner_rewards_summary()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_levels jsonb;v_out integer;v_soon integer;v_members integer;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select jsonb_object_agg(l::text,coalesce(n,0)),sum(coalesce(n,0))::integer into v_levels,v_members
 from generate_series(0,4) l
 left join (select r.current_level lv,count(*) n from gac_private.member_ranks(array(
   select p.user_id from public.gac_profiles p where p.status='active'
   and not exists(select 1 from gac_private.owners o where o.user_id=p.user_id))) r group by r.current_level) x on x.lv=l;
 select coalesce(sum(s.remaining_cents) filter(where s.expires_at>clock_timestamp()),0)::integer,
        coalesce(sum(s.remaining_cents) filter(where s.expires_at>clock_timestamp() and s.expires_at<=clock_timestamp()+interval '7 days'),0)::integer
 into v_out,v_soon
 from (select distinct c.user_id from gac_private.reward_credits c where c.source<>'preview') u
 cross join lateral gac_private.credit_state(u.user_id) s where s.source<>'preview';
 return jsonb_build_object('levels',v_levels,'members',v_members,'outstanding_cents',coalesce(v_out,0),'expiring_soon_cents',coalesce(v_soon,0),
  'enabled',(select enabled from gac_private.reward_settings where singleton));
end $$;
revoke all on function public.gac_owner_rewards_summary() from public,anon;
grant execute on function public.gac_owner_rewards_summary() to authenticated;
notify pgrst,'reload schema';
commit;
