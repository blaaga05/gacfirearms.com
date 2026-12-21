-- Rank rewards & logo credit.
-- * One-time credit per rank (Regular, Dedicated, Veteran, GAC Legend); amounts are owner-editable.
-- * GAC Legend streak bonus: every N main collections in a row held at GAC Legend (checked when recognition finishes).
--   Minis and test collections never count. Dropping below GAC Legend resets the streak.
-- * Credit is never cash. It only pays for logo numbers, oldest-expiring first; the member pays any difference.
-- * Credit expires a set number of months after it is earned (back-credit starts when the owner approves it).
-- * Nothing is granted automatically until the owner approves back-credit and turns rewards on.
begin;

create table if not exists gac_private.reward_settings(
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 enabled_at timestamptz,
 rank_cents integer[] not null default '{2000,2500,3000,5000}' check(cardinality(rank_cents)=4 and 0<all(rank_cents) and 100000>=all(rank_cents)),
 streak_every integer not null default 7 check(streak_every between 1 and 100),
 streak_cents integer not null default 2500 check(streak_cents between 1 and 100000),
 expiry_months integer not null default 3 check(expiry_months between 1 and 36),
 updated_at timestamptz not null default clock_timestamp()
);
insert into gac_private.reward_settings(singleton) values(true) on conflict do nothing;

create table if not exists gac_private.reward_credits(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.gac_profiles(user_id) on delete cascade,
 reward_key text not null,
 label text not null,
 amount_cents integer not null check(amount_cents>0),
 source text not null default 'auto' check(source in ('auto','backcredit','preview')),
 collection_id uuid references public.gac_collections(id) on delete set null,
 earned_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 expiry_notified_at timestamptz,
 unique(user_id,reward_key)
);

create table if not exists gac_private.reward_credit_uses(
 id uuid primary key default gen_random_uuid(),
 credit_id uuid not null references gac_private.reward_credits(id) on delete cascade,
 user_id uuid not null,
 amount_cents integer not null check(amount_cents>0),
 checkout_id uuid references gac_private.authorizenet_checkouts(id) on delete set null,
 order_id uuid references public.gac_orders(id) on delete set null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists reward_credit_uses_credit_idx on gac_private.reward_credit_uses(credit_id);
create index if not exists reward_credit_uses_checkout_idx on gac_private.reward_credit_uses(checkout_id);

create table if not exists gac_private.master_streaks(
 user_id uuid primary key references public.gac_profiles(user_id) on delete cascade,
 run integer not null default 0,
 last_collection_id uuid,
 updated_at timestamptz not null default clock_timestamp()
);

-- Owner-only display preview (sandbox): pretend rank numbers for one account. Never used for granting credit.
create table if not exists gac_private.rank_preview(
 user_id uuid primary key references public.gac_profiles(user_id) on delete cascade,
 groups_played integer not null,
 missed integer not null default 0,
 master_run integer not null default 0
);

alter table gac_private.authorizenet_checkouts add column if not exists credit_cents integer not null default 0 check(credit_cents>=0);

alter table gac_private.reward_settings enable row level security;
alter table gac_private.reward_credits enable row level security;
alter table gac_private.reward_credit_uses enable row level security;
alter table gac_private.master_streaks enable row level security;
alter table gac_private.rank_preview enable row level security;

create or replace function gac_private.is_main_collection(c public.gac_collections)
returns boolean language sql immutable set search_path='' as $$
 select not c.is_test and c.callsign !~* '(^|[^[:alnum:]])mini([^[:alnum:]]|$)'
$$;

-- A use counts while its order is kept, or while its card checkout is still open / under review.
create or replace function gac_private.credit_use_active(p_use uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from gac_private.reward_credit_uses x
  left join gac_private.authorizenet_checkouts k on k.id=x.checkout_id
  left join public.gac_orders o on o.id=coalesce(x.order_id,k.order_id)
  where x.id=p_use and (
   (o.id is not null and coalesce(o.payment_status,'paid') not in ('refunded','voided'))
   or (o.id is null and k.id is not null and (k.status='review' or (k.status='pending' and k.expires_at>clock_timestamp())))
  ))
$$;

create or replace function gac_private.credit_state(p_user uuid)
returns table(credit_id uuid,reward_key text,label text,amount_cents integer,used_cents integer,remaining_cents integer,earned_at timestamptz,expires_at timestamptz,source text)
language sql stable security definer set search_path='' as $$
 select c.id,c.reward_key,c.label,c.amount_cents,coalesce(u.used,0)::integer,greatest(0,c.amount_cents-coalesce(u.used,0))::integer,c.earned_at,c.expires_at,c.source
 from gac_private.reward_credits c
 left join lateral (select sum(x.amount_cents) used from gac_private.reward_credit_uses x where x.credit_id=c.id and gac_private.credit_use_active(x.id)) u on true
 where c.user_id=p_user
$$;

create or replace function gac_private.credit_balance(p_user uuid)
returns integer language sql stable security definer set search_path='' as $$
 select coalesce(sum(remaining_cents),0)::integer from gac_private.credit_state(p_user) where expires_at>clock_timestamp()
$$;

-- Spends up to p_cents of the member's credit, oldest-expiring first. Returns cents applied.
create or replace function gac_private.reserve_credit(p_user uuid,p_cents integer,p_checkout uuid,p_order uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare left_cents integer:=greatest(0,p_cents);r record;take integer;
begin
 perform 1 from public.gac_profiles where user_id=p_user for update;
 for r in select * from gac_private.credit_state(p_user) s where s.remaining_cents>0 and s.expires_at>clock_timestamp() order by s.expires_at,s.earned_at loop
  exit when left_cents<=0;
  take:=least(left_cents,r.remaining_cents);
  insert into gac_private.reward_credit_uses(credit_id,user_id,amount_cents,checkout_id,order_id) values(r.credit_id,p_user,take,p_checkout,p_order);
  left_cents:=left_cents-take;
 end loop;
 return greatest(0,p_cents)-left_cents;
end $$;

create or replace function gac_private.reward_push(p_user uuid,p_title text,p_body text)
returns void language sql security definer set search_path='' as $$
 insert into gac_private.appointment_push_queue(appointment_id,kind,recipients,title,body,url)
 values(null,'reward_credit',array[p_user],left(p_title,80),left(p_body,300),'/account.html#rewards')
$$;

create or replace function gac_private.money_text(p_cents integer)
returns text language sql immutable set search_path='' as $$
 select '$'||case when p_cents%100=0 then (p_cents/100)::text else to_char(p_cents/100.0,'FM999990.00') end
$$;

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
  perform gac_private.reward_push(p_user,'You earned '||gac_private.money_text(p_cents)||' GAC credit',
   p_reason||' Use it on logo numbers before '||to_char(v_exp at time zone 'America/New_York','Mon FMDD')||'.');
 end if;
 return true;
end $$;

-- Replays finished main collections in order to find each member's highest rank and current GAC Legend run.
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
 brk as (select l.*,sum(case when lv<4 then 1 else 0 end) over(partition by user_id order by created_at,id) b from lvl l),
 last_b as (select distinct on (user_id) user_id,b from brk order by user_id,created_at desc,id desc)
 select l.user_id,max(l.lv)::integer,
  (array_agg(l.lv order by l.created_at desc,l.id desc))[1]::integer,
  (select count(*) from brk x join last_b y on y.user_id=x.user_id and y.b=x.b where x.user_id=l.user_id and x.lv=4)::integer,
  (array_agg(l.id order by l.created_at desc,l.id desc))[1]
 from lvl l group by l.user_id
$$;

-- Runs once when a main collection finishes recognition.
create or replace function gac_private.award_collection_rewards(p_collection uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s gac_private.reward_settings;r record;lvl integer;st gac_private.master_streaks;v_run integer;v_label text;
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
  v_run:=case when r.current_level>=4 then coalesce(st.run,0)+1 else 0 end;
  insert into gac_private.master_streaks(user_id,run,last_collection_id,updated_at) values(r.user_id,v_run,p_collection,clock_timestamp())
  on conflict(user_id) do update set run=excluded.run,last_collection_id=excluded.last_collection_id,updated_at=excluded.updated_at;
  if v_run>0 and v_run%s.streak_every=0 then
   perform gac_private.grant_reward(r.user_id,'streak:'||p_collection,'GAC Legend streak · '||v_run||' in a row',s.streak_cents,'auto',p_collection,
    'You held GAC Legend for '||v_run||' collections in a row.');
  end if;
 end loop;
end $$;

create or replace function gac_private.award_rewards_after_recognition()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state='recognized' and old.state is distinct from 'recognized' and new.archived_at is null and gac_private.is_main_collection(new) then
  perform gac_private.award_collection_rewards(new.id);
 end if;
 return new;
end $$;
drop trigger if exists gac_award_rank_rewards on public.gac_collections;
create trigger gac_award_rank_rewards after update of state on public.gac_collections
 for each row execute function gac_private.award_rewards_after_recognition();

create or replace function gac_private.queue_reward_expiry_reminders()
returns integer language plpgsql security definer set search_path='' as $$
declare r record;n integer:=0;
begin
 for r in select c.id,c.user_id,s.remaining_cents,c.expires_at from gac_private.reward_credits c
  cross join lateral (select x.remaining_cents from gac_private.credit_state(c.user_id) x where x.credit_id=c.id) s
  join public.gac_profiles p on p.user_id=c.user_id and p.status='active'
  where c.source<>'preview' and c.expiry_notified_at is null and s.remaining_cents>0
   and c.expires_at>clock_timestamp() and c.expires_at<=clock_timestamp()+interval '7 days' loop
  perform gac_private.reward_push(r.user_id,gac_private.money_text(r.remaining_cents)||' GAC credit expires soon',
   'Your credit expires '||to_char(r.expires_at at time zone 'America/New_York','Mon FMDD')||'. Use it on logo numbers before then.');
  update gac_private.reward_credits set expiry_notified_at=clock_timestamp() where id=r.id;
  n:=n+1;
 end loop;
 return n;
end $$;

-- ---------- Member functions ----------

-- The member's rank (online-bar rules). The owner's sandbox preview row only changes what this screen shows.
create or replace function public.gac_my_rank()
returns table(badge_key text,badge_label text,groups_played integer,groups_open integer,
              next_label text,next_needed integer,misses_left integer)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare
 v_uid uuid:=auth.uid();
 r record;
 pv gac_private.rank_preview;
 v_played integer;v_open integer;v_missed integer;v_level integer;v_first boolean;
 v_next integer;
 v_miss integer;
begin
 if v_uid is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 select * into r from gac_private.member_ranks(array[v_uid]);
 if not found then return; end if;
 v_played:=r.groups_played;v_open:=r.groups_open;v_missed:=r.missed_regular_groups;v_level:=r.current_level;v_first:=r.first_mission;
 select * into pv from gac_private.rank_preview where user_id=v_uid;
 if found then v_played:=pv.groups_played;v_open:=0;v_missed:=pv.missed;v_level:=gac_private.rank_level(v_played,v_missed);v_first:=false;end if;
 select min(n) into v_next from generate_series(1,40) n
  where gac_private.rank_level(v_played+n,0)>v_level;
 if v_level>0 then
  select min(k) into v_miss from generate_series(1,40) k
   where gac_private.rank_level(v_played,v_missed+k)<v_level;
 end if;
 return query
 select b.rank_key,b.rank_label,v_played,v_open,
        nb.rank_label,v_next,v_miss
 from gac_private.rank_badge(v_level,v_first) b
 left join lateral gac_private.rank_badge(gac_private.rank_level(v_played+v_next,0),false) nb on v_next is not null;
end
$$;

create or replace function public.gac_my_rewards()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid();s gac_private.reward_settings;r record;pv gac_private.rank_preview;v_level integer:=0;v_run integer:=0;ladder jsonb:='[]'::jsonb;i integer;v_label text;
begin
 if v_uid is null or not (public.gac_is_member() or public.gac_is_owner()) then
  raise exception 'Membership required' using errcode='42501';
 end if;
 select * into strict s from gac_private.reward_settings where singleton;
 select * into r from gac_private.member_ranks(array[v_uid]);
 if found then v_level:=r.current_level;end if;
 select coalesce(run,0) into v_run from gac_private.master_streaks where user_id=v_uid;
 v_run:=coalesce(v_run,0);
 select * into pv from gac_private.rank_preview where user_id=v_uid;
 if found then v_level:=gac_private.rank_level(pv.groups_played,pv.missed);v_run:=pv.master_run;end if;
 for i in 1..4 loop
  select b.rank_label into v_label from gac_private.rank_badge(i,false) b;
  ladder:=ladder||jsonb_build_object('level',i,'label',v_label,'amount_cents',s.rank_cents[i],
   'earned',exists(select 1 from gac_private.reward_credits c where c.user_id=v_uid and c.reward_key='rank:'||i),
   'reached',v_level>=i);
 end loop;
 return jsonb_build_object(
  'enabled',s.enabled,
  'balance_cents',gac_private.credit_balance(v_uid),
  'level',v_level,
  'ladder',ladder,
  'streak',jsonb_build_object('every',s.streak_every,'cents',s.streak_cents,'run',v_run,'is_legend',v_level>=4),
  'expiry_months',s.expiry_months,
  'credits',coalesce((select jsonb_agg(jsonb_build_object('label',x.label,'amount_cents',x.amount_cents,'remaining_cents',x.remaining_cents,
     'earned_at',x.earned_at,'expires_at',x.expires_at,
     'status',case when x.remaining_cents=0 then 'used' when x.expires_at<=clock_timestamp() then 'expired' else 'available' end)
    order by x.earned_at desc) from gac_private.credit_state(v_uid) x),'[]'::jsonb));
end $$;

-- Full-credit checkout: credit covers every selected number, so no card payment is needed.
create or replace function public.gac_credit_checkout(p_collection uuid,p_numbers integer[],p_acknowledged boolean,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.gac_collections;p public.gac_profiles;nums integer[];tokens uuid[];v_total integer;v_balance integer;v_applied integer;oid uuid;ref text;
begin
 if auth.uid() is null or not public.gac_is_member() then raise exception 'Active membership required' using errcode='42501';end if;
 if p_acknowledged is distinct from true or p_request is null then raise exception 'Purchase acknowledgment required';end if;
 ref:='CREDIT-'||p_request::text;
 select o.id into oid from public.gac_orders o where o.payment_reference=ref and o.user_id=auth.uid();
 if oid is not null then return jsonb_build_object('order_id',oid,'already',true);end if;
 select * into strict c from public.gac_collections where id=p_collection for update;
 if c.is_test or c.archived_at is not null or c.state<>'open' or c.price_cents<=0 or c.release_at>clock_timestamp() or c.recognition_at<=clock_timestamp() then raise exception 'Choose an open live collection';end if;
 select * into strict p from public.gac_profiles where user_id=auth.uid();
 if p.status<>'active' or not exists(select 1 from auth.users where id=p.user_id and email_confirmed_at is not null) then raise exception 'Active verified membership required';end if;
 select array_agg(x order by x) into nums from unnest(p_numbers)x;
 if coalesce(cardinality(nums),0)<1 or cardinality(nums)>200 or (select count(distinct x) from unnest(nums)x)<>cardinality(nums) then raise exception 'Select distinct numbers';end if;
 if exists(select 1 from gac_private.authorizenet_checkouts where user_id=p.user_id and collection_id=c.id and status='pending' and expires_at>clock_timestamp()) then
  raise exception 'An earlier card checkout is still open. Finish it or wait for its hold to expire.';
 end if;
 select array_agg(h.hold_id order by h.edition_number) into tokens from gac_private.number_holds h where h.collection_id=c.id and h.user_id=p.user_id and h.edition_number=any(nums) and h.expires_at>clock_timestamp();
 if coalesce(cardinality(tokens),0)<>cardinality(nums) or exists(select 1 from unnest(nums)x where x<1 or x>c.quantity) or exists(select 1 from public.gac_numbers where collection_id=c.id and edition_number=any(nums)) then raise exception 'Your number holds changed. Refresh and select available numbers again.';end if;
 v_total:=c.price_cents*cardinality(nums);
 v_balance:=gac_private.credit_balance(p.user_id);
 if v_balance<v_total then raise exception 'Your credit no longer covers this order. Refresh and check out again.';end if;
 insert into public.gac_orders(user_id,collection_id,payment_reference,amount_cents,currency,paid_at,assignment_kind,acknowledgment,acknowledged_at)
 values(p.user_id,c.id,ref,0,c.currency,clock_timestamp(),'complimentary',(select recognition_statement from public.gac_requirements where singleton),now()) returning id into oid;
 v_applied:=gac_private.reserve_credit(p.user_id,v_total,null,oid);
 if v_applied<>v_total then raise exception 'Your credit no longer covers this order. Refresh and check out again.';end if;
 delete from gac_private.number_holds where collection_id=c.id and hold_id=any(tokens);
 insert into public.gac_numbers(collection_id,edition_number,order_id,user_id,callsign_at_purchase)
 select c.id,x,oid,p.user_id,p.callsign from unnest(nums)x;
 return jsonb_build_object('order_id',oid,'numbers',nums,'credit_cents',v_applied,'already',false);
end $$;

-- Card checkout now applies available credit first; the card is charged only the difference.
create or replace function public.gac_begin_hosted_checkout(p_collection uuid, p_numbers integer[], p_acknowledged boolean, p_request uuid)
 returns uuid language plpgsql security definer set search_path to '' as $function$
declare c public.gac_collections;p public.gac_profiles;i gac_private.authorizenet_checkouts;nums integer[];tokens uuid[];deadline timestamptz;v_total integer;v_credit integer;v_applied integer;
begin
 -- Active verified members may check out; totals and holds remain server-controlled.
 if auth.uid() is null or not public.gac_is_member() then raise exception 'Active membership required' using errcode='42501';end if;
 if not public.gac_checkout_enabled() then raise exception 'Checkout temporarily unavailable. GAC is not accepting new payments.' using errcode='55000';end if;
 if p_acknowledged is distinct from true or p_request is null then raise exception 'Purchase acknowledgment required';end if;
 select * into strict c from public.gac_collections where id=p_collection for update;
 if c.is_test or c.archived_at is not null or c.state<>'open' or c.release_at>clock_timestamp() or c.recognition_at<=clock_timestamp() then raise exception 'Choose an open live collection';end if;
 select * into strict p from public.gac_profiles where user_id=auth.uid();
 if p.status<>'active' or not exists(select 1 from auth.users where id=p.user_id and email_confirmed_at is not null) then raise exception 'Active verified membership required';end if;
 select array_agg(x order by x) into nums from unnest(p_numbers)x;
 if coalesce(cardinality(nums),0)<1 or cardinality(nums)>200 or (select count(distinct x) from unnest(nums)x)<>cardinality(nums) then raise exception 'Select distinct numbers';end if;
 -- A released, expired, or replaced hold must not keep a member locked to an abandoned form.
 -- Preserve the intent/invoice so any late payment still reconciles into owner review.
 update gac_private.authorizenet_checkouts a set status='expired',token=null
 where a.user_id=p.user_id and a.collection_id=c.id and a.status='pending'
 and (a.expires_at<=clock_timestamp() or
  (select array_agg(h.hold_id order by h.edition_number) from gac_private.number_holds h
   where h.collection_id=a.collection_id and h.user_id=a.user_id
   and h.edition_number=any(a.numbers) and h.expires_at>clock_timestamp()) is distinct from a.hold_ids);
 select * into i from gac_private.authorizenet_checkouts where request_id=p_request;
 if found then
  if i.user_id<>p.user_id or i.collection_id<>c.id or i.numbers is distinct from nums then raise exception 'Checkout request conflict';end if;
  if i.status<>'pending' or i.expires_at<=clock_timestamp() then raise exception 'This checkout expired or has already been processed';end if;
  return i.id;
 end if;
 select * into i from gac_private.authorizenet_checkouts where user_id=p.user_id and collection_id=c.id and status='pending' and expires_at>clock_timestamp() order by created_at desc limit 1;
 if found then
  if i.numbers is distinct from nums then raise exception 'An earlier checkout is still open. Finish it or wait for its hold to expire before changing this cart.';end if;
  return i.id;
 end if;
 select array_agg(h.hold_id order by h.edition_number),min(h.expires_at) into tokens,deadline from gac_private.number_holds h where h.collection_id=c.id and h.user_id=p.user_id and h.edition_number=any(nums) and h.expires_at>clock_timestamp();
 if coalesce(cardinality(tokens),0)<>cardinality(nums) or exists(select 1 from unnest(nums)x where x<1 or x>c.quantity) or exists(select 1 from public.gac_numbers where collection_id=c.id and edition_number=any(nums)) then raise exception 'Your number holds changed. Refresh and select available numbers again.';end if;
 if deadline<clock_timestamp()+interval '90 seconds' then raise exception 'Less than 90 seconds remains on your hold. Wait for it to expire, then select numbers again.';end if;
 v_total:=c.price_cents*cardinality(nums);
 v_credit:=gac_private.credit_balance(p.user_id);
 if v_credit>=v_total then raise exception 'Your GAC credit covers this whole order. Refresh the page and check out again to use your credit.';end if;
 insert into gac_private.authorizenet_checkouts(request_id,user_id,collection_id,numbers,hold_ids,amount_cents,currency,acknowledgment,callsign,expires_at)
 values(p_request,p.user_id,c.id,nums,tokens,v_total,c.currency,(select recognition_statement from public.gac_requirements where singleton),p.callsign,deadline) returning id into i.id;
 if v_credit>0 then
  v_applied:=gac_private.reserve_credit(p.user_id,v_credit,i.id,null);
  if v_applied>0 then update gac_private.authorizenet_checkouts set amount_cents=v_total-v_applied,credit_cents=v_applied where id=i.id;end if;
 end if;
 return i.id;
end $function$;

-- ---------- Owner functions ----------

create or replace function public.gac_owner_reward_settings()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare s gac_private.reward_settings;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into strict s from gac_private.reward_settings where singleton;
 return jsonb_build_object('enabled',s.enabled,'enabled_at',s.enabled_at,'rank_cents',s.rank_cents,'streak_every',s.streak_every,'streak_cents',s.streak_cents,'expiry_months',s.expiry_months);
end $$;

create or replace function public.gac_owner_save_reward_settings(p_rank_cents integer[],p_streak_every integer,p_streak_cents integer,p_expiry_months integer)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if cardinality(p_rank_cents)<>4 or not (0<all(p_rank_cents)) or not (100000>=all(p_rank_cents)) then raise exception 'Enter four rank amounts between $0.01 and $1,000';end if;
 if p_streak_every not between 1 and 100 then raise exception 'Streak length must be 1 to 100 collections';end if;
 if p_streak_cents not between 1 and 100000 then raise exception 'Streak bonus must be $0.01 to $1,000';end if;
 if p_expiry_months not between 1 and 36 then raise exception 'Expiry must be 1 to 36 months';end if;
 update gac_private.reward_settings set rank_cents=p_rank_cents,streak_every=p_streak_every,streak_cents=p_streak_cents,expiry_months=p_expiry_months,updated_at=clock_timestamp() where singleton;
 return public.gac_owner_reward_settings();
end $$;

-- Who would receive back-credit right now (ranks already reached, not yet credited).
create or replace function public.gac_owner_backcredit_preview()
returns table(user_id uuid,callsign text,peak_label text,current_label text,master_run integer,rewards text[],amount_cents integer)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare s gac_private.reward_settings;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into strict s from gac_private.reward_settings where singleton;
 return query
 select h.user_id,p.callsign,pk.rank_label,cu.rank_label,h.master_run,
  array_agg(b.rank_label order by l),sum(s.rank_cents[l])::integer
 from gac_private.reward_history() h
 join public.gac_profiles p on p.user_id=h.user_id
 cross join lateral generate_series(1,least(4,h.peak_level)) l
 cross join lateral gac_private.rank_badge(l,false) b
 cross join lateral gac_private.rank_badge(h.peak_level,false) pk
 cross join lateral gac_private.rank_badge(h.current_level,false) cu
 where not exists(select 1 from gac_private.reward_credits c where c.user_id=h.user_id and c.reward_key='rank:'||l)
 group by h.user_id,p.callsign,pk.rank_label,cu.rank_label,h.master_run
 order by sum(s.rank_cents[l]) desc,p.callsign;
end $$;

-- Grants the previewed back-credit (expiry starts now), seeds GAC Legend streaks from history, and turns rewards on.
create or replace function public.gac_owner_approve_backcredit()
returns jsonb language plpgsql security definer set search_path='' as $$
declare s gac_private.reward_settings;r record;n integer:=0;total integer:=0;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into strict s from gac_private.reward_settings where singleton for update;
 for r in select h.user_id,l,b.rank_label from gac_private.reward_history() h
   cross join lateral generate_series(1,least(4,h.peak_level)) l
   cross join lateral gac_private.rank_badge(l,false) b loop
  if gac_private.grant_reward(r.user_id,'rank:'||r.l,r.rank_label||' rank reward',s.rank_cents[r.l],'backcredit',null,'Back-credit for reaching '||r.rank_label||'.') then
   n:=n+1;total:=total+s.rank_cents[r.l];
  end if;
 end loop;
 insert into gac_private.master_streaks(user_id,run,last_collection_id,updated_at)
 select h.user_id,h.master_run,h.last_collection,clock_timestamp() from gac_private.reward_history() h
 on conflict(user_id) do nothing;
 update gac_private.reward_settings set enabled=true,enabled_at=coalesce(enabled_at,clock_timestamp()),updated_at=clock_timestamp() where singleton;
 return jsonb_build_object('granted',n,'amount_cents',total,'enabled',true);
end $$;

create or replace function public.gac_owner_set_rewards_enabled(p_enabled boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 update gac_private.reward_settings set enabled=coalesce(p_enabled,false),enabled_at=case when p_enabled then coalesce(enabled_at,clock_timestamp()) else enabled_at end,updated_at=clock_timestamp() where singleton;
 return public.gac_owner_reward_settings();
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
  (select jsonb_agg(jsonb_build_object('label',x.label,'amount_cents',x.amount_cents,'remaining_cents',x.remaining_cents,'source',x.source,'earned_at',x.earned_at,'expires_at',x.expires_at) order by x.earned_at desc) from gac_private.credit_state(p.user_id) x)
 from public.gac_profiles p
 where exists(select 1 from gac_private.reward_credits c where c.user_id=p.user_id and c.source<>'preview')
 order by p.callsign;
end $$;

revoke all on function gac_private.is_main_collection(public.gac_collections) from public,anon,authenticated;
revoke all on function gac_private.credit_use_active(uuid) from public,anon,authenticated;
revoke all on function gac_private.credit_state(uuid) from public,anon,authenticated;
revoke all on function gac_private.credit_balance(uuid) from public,anon,authenticated;
revoke all on function gac_private.reserve_credit(uuid,integer,uuid,uuid) from public,anon,authenticated;
revoke all on function gac_private.reward_push(uuid,text,text) from public,anon,authenticated;
revoke all on function gac_private.grant_reward(uuid,text,text,integer,text,uuid,text) from public,anon,authenticated;
revoke all on function gac_private.reward_history() from public,anon,authenticated;
revoke all on function gac_private.award_collection_rewards(uuid) from public,anon,authenticated;
revoke all on function gac_private.queue_reward_expiry_reminders() from public,anon,authenticated;
do $$ declare f text; begin
 foreach f in array array['gac_my_rank()','gac_my_rewards()','gac_credit_checkout(uuid,integer[],boolean,uuid)','gac_begin_hosted_checkout(uuid,integer[],boolean,uuid)',
  'gac_owner_reward_settings()','gac_owner_save_reward_settings(integer[],integer,integer,integer)','gac_owner_backcredit_preview()',
  'gac_owner_approve_backcredit()','gac_owner_set_rewards_enabled(boolean)','gac_owner_member_credits()'] loop
  execute format('revoke all on function public.%s from public,anon',f);
  execute format('grant execute on function public.%s to authenticated',f);
 end loop;
end $$;

select cron.unschedule(jobid) from cron.job where jobname='gac-reward-expiry-reminders';
select cron.schedule('gac-reward-expiry-reminders','47 14 * * *','select gac_private.queue_reward_expiry_reminders()');

notify pgrst,'reload schema';
commit;
