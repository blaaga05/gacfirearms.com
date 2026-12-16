-- One owner activity list for the Payments area: logo purchases, owner-assigned numbers,
-- payment requests and refunds, newest first. Callsign only (no email/phone) by design.
begin;

create or replace function public.gac_owner_payment_activity()
returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  return (select coalesce(jsonb_agg(x order by x.at desc),'[]'::jsonb) from (
    -- Logo orders (card checkout, owner-assigned, or created by a paid payment request)
    (select 'order:'||o.id as id,
       case when pr.id is not null then 'request' when o.assignment_kind is not null then 'assigned' else 'purchase' end as kind,
       o.paid_at as at,o.user_id as member_id,p.callsign,c.callsign as collection,
       coalesce((select array_agg(n.edition_number order by n.edition_number) from public.gac_numbers n where n.order_id=o.id),
                (select array_agg((e->>'edition_number')::int order by (e->>'edition_number')::int) from jsonb_array_elements(o.purchased_numbers) e)) as numbers,
       o.amount_cents,coalesce(o.assignment_kind,o.payment_status) as status,
       nullif(regexp_replace(o.payment_reference,'^AUTHNET-',''),o.payment_reference) as transaction_id,
       o.id as order_id,coalesce(pr.description,case o.assignment_kind when 'complimentary' then 'Assigned free' when 'external_payment' then 'Assigned · paid outside the site' end) as description,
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
    -- Payment requests that are not (yet) an order: plain amount requests, open, review or cancelled ones
    (select 'request:'||r.id,'request',coalesce(r.paid_at,r.created_at),r.member_id,p.callsign,c.callsign,r.numbers,
       r.amount_cents,r.status,r.transaction_id,null::uuid,r.description,false
     from gac_private.payment_requests r join public.gac_profiles p on p.user_id=r.member_id left join public.gac_collections c on c.id=r.collection_id
     where r.order_id is null
     order by coalesce(r.paid_at,r.created_at) desc limit 200)
    union all
    -- Refunds seen from Authorize.net for logo payments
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
end $function$;
revoke all on function public.gac_owner_payment_activity() from public,anon;
grant execute on function public.gac_owner_payment_activity() to authenticated;
commit;
