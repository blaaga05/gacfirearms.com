CREATE OR REPLACE FUNCTION public.gac_owner_payment_activity()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.at desc),'[]'::jsonb) from (
    (select 'order:'||o.id as id,
       case when pr.id is not null then 'request' when o.payment_reference like 'CREDIT-%' then 'credit' when o.assignment_kind is not null then 'assigned' else 'purchase' end as kind,
       o.paid_at as at,o.user_id as member_id,p.callsign,c.callsign as collection,
       coalesce((select array_agg(n.edition_number order by n.edition_number) from public.gac_numbers n where n.order_id=o.id),
                (select array_agg((e->>'edition_number')::int order by (e->>'edition_number')::int) from jsonb_array_elements(o.purchased_numbers) e)) as numbers,
       case when o.payment_reference like 'CREDIT-%' then coalesce((select sum(u.amount_cents) from gac_private.reward_credit_uses u where u.order_id=o.id),0)::integer else o.amount_cents end as amount_cents,case when o.payment_reference like 'CREDIT-%' and o.payment_status not in ('refunded','voided') then 'credit' when o.payment_reference like 'CREDIT-%' then o.payment_status else coalesce(o.assignment_kind,o.payment_status) end as status,
       nullif(regexp_replace(o.payment_reference,'^AUTHNET-',''),o.payment_reference) as transaction_id,
       o.id as order_id,coalesce(pr.description,case when o.payment_reference like 'CREDIT-%' then 'Paid with GAC credit' when coalesce(i.credit_cents,0)>0 then 'Card '||gac_private.money_text(o.amount_cents)||' + GAC credit '||gac_private.money_text(i.credit_cents) end,case o.assignment_kind when 'complimentary' then 'Assigned free' when 'external_payment' then 'Assigned · paid outside the site' end) as description,
       (i.id is not null and i.transaction_id is not null and o.payment_status in ('paid','partially_refunded','refund_pending')
        and exists(select 1 from public.gac_numbers n where n.order_id=o.id)
        and c.state='open' and c.archived_at is null and (c.recognition_at is null or c.recognition_at>clock_timestamp())
        and not exists(select 1 from public.gac_recognitions where collection_id=c.id)) as refundable
     from public.gac_orders o
     join public.gac_profiles p on p.user_id=o.user_id
     join public.gac_collections c on c.id=o.collection_id
     left join gac_private.authorizenet_checkouts i on i.order_id=o.id
     left join gac_private.payment_requests pr on pr.order_id=o.id
     where o.is_test is not true
     order by o.paid_at desc limit 300)
    union all
    (select 'request:'||r.id,'request',coalesce(r.paid_at,r.created_at),r.member_id,p.callsign,c.callsign,r.numbers,
       r.amount_cents,r.status,r.transaction_id,null::uuid,r.description,false
     from gac_private.payment_requests r join public.gac_profiles p on p.user_id=r.member_id left join public.gac_collections c on c.id=r.collection_id
     where r.order_id is null
     order by coalesce(r.paid_at,r.created_at) desc limit 200)
    union all
    (select 'refund:'||t.transaction_id,'refund',t.observed_at,i.user_id,p.callsign,c.callsign,
       (select array_agg(edition_number order by edition_number) from gac_private.refund_number_releases rr where rr.checkout_id=i.id),
       t.amount_cents,t.status,t.transaction_id,i.order_id,'Refund of transaction '||coalesce(t.reference_transaction,''),false
     from gac_private.gateway_transactions t
     join gac_private.authorizenet_checkouts i on i.id=t.checkout_id
     join public.gac_profiles p on p.user_id=i.user_id
     join public.gac_collections c on c.id=i.collection_id
     where t.kind='refundTransaction'
     order by t.observed_at desc limit 200)
  ) x);
end $function$
;
-- Owner's Rewards tab: every ranked or credit-holding member, how close they are to the next rank reward, and their balance.
create or replace function public.gac_owner_rank_watch()
returns table(user_id uuid,callsign text,level integer,level_label text,played integer,open_now integer,missed integer,
              next_label text,to_next integer,next_reward_cents integer,balance_cents integer,streak_run integer,streak_left integer)
language plpgsql stable security definer set search_path='' as $$
#variable_conflict use_column
declare s gac_private.reward_settings;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into strict s from gac_private.reward_settings where singleton;
 return query
 with r as (
  select * from gac_private.member_ranks(array(
   select p.user_id from public.gac_profiles p where p.status='active'
   and not exists(select 1 from gac_private.owners o where o.user_id=p.user_id)))
 ), n as (
  select r.*,(select min(k) from generate_series(1,60) k where gac_private.rank_level(r.groups_played+k,0)>r.current_level) nk from r
 )
 select n.user_id,p.callsign,n.current_level,cb.rank_label,n.groups_played,n.groups_open,n.missed_regular_groups,
  nb.rank_label,
  case when n.nk is null then null else greatest(0,n.nk-n.groups_open) end,
  case when n.nk is null then null
       when exists(select 1 from gac_private.reward_credits c where c.user_id=n.user_id and c.reward_key='rank:'||gac_private.rank_level(n.groups_played+n.nk,0)) then 0
       else s.rank_cents[gac_private.rank_level(n.groups_played+n.nk,0)] end,
  gac_private.credit_balance(n.user_id),
  coalesce(ms.run,0),
  case when n.current_level>=4 then s.streak_every-(coalesce(ms.run,0)%s.streak_every) end
 from n
 join public.gac_profiles p on p.user_id=n.user_id
 cross join lateral gac_private.rank_badge(n.current_level,false) cb
 left join lateral gac_private.rank_badge(gac_private.rank_level(n.groups_played+n.nk,0),false) nb on n.nk is not null
 left join gac_private.master_streaks ms on ms.user_id=n.user_id
 where n.groups_played+n.groups_open>0 or gac_private.credit_balance(n.user_id)>0
 order by 9 nulls last,p.callsign;
end $$;
revoke all on function public.gac_owner_rank_watch() from public,anon;
grant execute on function public.gac_owner_rank_watch() to authenticated;
notify pgrst,'reload schema';
