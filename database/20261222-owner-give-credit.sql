-- Owner can give GAC credit to one member (amount + reason), and take back a gift that hasn't been used.
-- Gifts follow the same rules as rank credit: logo numbers only, opt-in at checkout, expiry from settings.
begin;
alter table gac_private.reward_credits drop constraint if exists reward_credits_source_check;
alter table gac_private.reward_credits add constraint reward_credits_source_check check(source in ('auto','backcredit','preview','owner'));

create or replace function public.gac_owner_give_credit(p_user uuid,p_cents integer,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_reason text:=left(nullif(trim(p_reason),''),80);v_cs text;v_key text:='owner:'||gen_random_uuid()::text;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_cents is null or p_cents<1 or p_cents>100000 then raise exception 'Enter an amount between $0.01 and $1,000';end if;
 select callsign into v_cs from public.gac_profiles where user_id=p_user and status='active';
 if v_cs is null then raise exception 'Choose an active member';end if;
 if exists(select 1 from gac_private.owners o where o.user_id=p_user) then raise exception 'Owner accounts can''t receive credit';end if;
 perform gac_private.grant_reward(p_user,v_key,coalesce(v_reason,'Credit from GAC'),p_cents,'owner',null,
  coalesce(v_reason||'.','GAC added credit to your account.'));
 return jsonb_build_object('callsign',v_cs,'amount_cents',p_cents);
end $$;

-- Take back an owner gift only while none of it has been used (or held by an open checkout).
create or replace function public.gac_owner_remove_credit(p_credit uuid)
returns void language plpgsql security definer set search_path='' as $$
declare c gac_private.reward_credits;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into c from gac_private.reward_credits where id=p_credit for update;
 if not found then raise exception 'Credit not found';end if;
 if c.source<>'owner' then raise exception 'Only credit you gave by hand can be removed';end if;
 if exists(select 1 from gac_private.reward_credit_uses u where u.credit_id=c.id and gac_private.credit_use_active(u.id)) then
  raise exception 'Some of this credit is already used or in a checkout, so it can''t be removed';
 end if;
 delete from gac_private.reward_credits where id=c.id;
end $$;

create or replace function public.gac_owner_member_credits()
returns table(user_id uuid,callsign text,balance_cents integer,earned_cents integer,used_cents integer,streak_run integer,credits jsonb)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 return query
 select p.user_id,p.callsign,gac_private.credit_balance(p.user_id),
  (select coalesce(sum(x.amount_cents),0)::integer from gac_private.credit_state(p.user_id) x),
  (select coalesce(sum(x.used_cents),0)::integer from gac_private.credit_state(p.user_id) x),
  coalesce((select m.run from gac_private.master_streaks m where m.user_id=p.user_id),0),
  (select jsonb_agg(jsonb_build_object('id',x.credit_id,'label',x.label,'amount_cents',x.amount_cents,'remaining_cents',x.remaining_cents,'used_cents',x.used_cents,'source',x.source,'earned_at',x.earned_at,'expires_at',x.expires_at) order by x.earned_at desc) from gac_private.credit_state(p.user_id) x)
 from public.gac_profiles p
 where exists(select 1 from gac_private.reward_credits c where c.user_id=p.user_id and c.source<>'preview')
 order by p.callsign;
end $$;

-- Gift notifications read "GAC sent you $X credit" instead of "You earned".
create or replace function gac_private.grant_reward(p_user uuid,p_key text,p_label text,p_cents integer,p_source text,p_collection uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s gac_private.reward_settings;v_id uuid;v_exp timestamptz;
begin
 select * into strict s from gac_private.reward_settings where singleton;
 v_exp:=clock_timestamp()+make_interval(months=>s.expiry_months);
 insert into gac_private.reward_credits(user_id,reward_key,label,amount_cents,source,collection_id,earned_at,expires_at)
 values(p_user,p_key,p_label,p_cents,p_source,p_collection,clock_timestamp(),v_exp)
 on conflict(user_id,reward_key) do nothing returning id into v_id;
 if v_id is null then return false;end if;
 if p_source<>'preview' then
  perform gac_private.reward_push(p_user,
   case when p_source='owner' then 'GAC sent you '||gac_private.money_text(p_cents)||' credit' else 'You earned '||gac_private.money_text(p_cents)||' GAC credit' end,
   p_reason||' Use it on logo numbers before '||to_char(v_exp at time zone 'America/New_York','Mon FMDD')||'.');
 end if;
 return true;
end $$;
revoke all on function gac_private.grant_reward(uuid,text,text,integer,text,uuid,text) from public,anon,authenticated;

revoke all on function public.gac_owner_give_credit(uuid,integer,text) from public,anon;
grant execute on function public.gac_owner_give_credit(uuid,integer,text) to authenticated;
revoke all on function public.gac_owner_remove_credit(uuid) from public,anon;
grant execute on function public.gac_owner_remove_credit(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
