-- Customer order emails for physical orders only (store merchandise and firearms). Digital logo purchases are never queued.
-- Starts off and in test mode. While off, nothing is queued, so turning it on never emails past orders.
create table gac_private.order_email_settings (
 singleton boolean primary key default true check (singleton),
 enabled boolean not null default false,
 live_mode boolean not null default false,
 test_recipient text,
 updated_at timestamptz not null default clock_timestamp()
);
insert into gac_private.order_email_settings(test_recipient) values ('blake@gacfirearms.com');

create table gac_private.order_email_queue (
 queue_id uuid primary key default gen_random_uuid(),
 kind text not null check (kind in ('store_confirmed','store_shipped','store_delivered','firearm_received','firearm_approved','firearm_denied','firearm_shipped','firearm_delivered')),
 order_id uuid not null,
 status text not null default 'pending' check (status in ('pending','processing','sent','failed','skipped')),
 attempt_count integer not null default 0,
 next_attempt_at timestamptz not null default clock_timestamp(),
 locked_until timestamptz,
 sent_at timestamptz,
 was_test boolean,
 last_error text,
 created_at timestamptz not null default clock_timestamp(),
 unique (kind, order_id)
);
create index order_email_queue_due_idx on gac_private.order_email_queue(next_attempt_at) where status in ('pending','processing');
alter table gac_private.order_email_settings enable row level security;
alter table gac_private.order_email_queue enable row level security;
revoke all on gac_private.order_email_settings, gac_private.order_email_queue from public, anon, authenticated, service_role;

-- Status emails wait two minutes so a mis-click or late tracking number can be fixed before the customer sees it.
create or replace function gac_private.queue_order_email(p_kind text, p_order uuid, p_delay interval)
returns void language plpgsql security definer set search_path to '' as $f$
begin
 if not exists (select 1 from gac_private.order_email_settings where enabled) then return; end if;
 insert into gac_private.order_email_queue(kind, order_id, next_attempt_at)
 values (p_kind, p_order, clock_timestamp() + p_delay)
 on conflict (kind, order_id) do update
  set status='pending', attempt_count=0, last_error=null, next_attempt_at=excluded.next_attempt_at
  where gac_private.order_email_queue.status='skipped';
end $f$;

-- An email problem must never block an order, so errors here are only logged.
create or replace function gac_private.queue_store_order_email()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
 if tg_op='INSERT' then
  if new.payment_status='paid' then perform gac_private.queue_order_email('store_confirmed', new.id, interval '0'); end if;
 elsif new.fulfillment_status is distinct from old.fulfillment_status and new.fulfillment_status in ('shipped','delivered') then
  perform gac_private.queue_order_email('store_'||new.fulfillment_status, new.id, interval '2 minutes');
 end if;
 return new;
exception when others then raise warning 'Order email was not queued: %', sqlerrm; return new;
end $f$;
create trigger gac_queue_store_order_email after insert or update of fulfillment_status on public.gac_store_orders
 for each row execute function gac_private.queue_store_order_email();

create or replace function gac_private.queue_firearm_order_email()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
 if new.status is distinct from old.status then
  if new.status='authorized_pending_review' and old.status='pending_authorization' then
   perform gac_private.queue_order_email('firearm_received', new.id, interval '0');
  elsif new.status='captured' then
   perform gac_private.queue_order_email('firearm_approved', new.id, interval '0');
  elsif new.status='cancelled' and old.status='void_processing' then
   perform gac_private.queue_order_email('firearm_denied', new.id, interval '0');
  end if;
 end if;
 if new.shipment_status is distinct from old.shipment_status and new.shipment_status in ('shipped','delivered') and new.transfer_method='destination_ffl' then
  perform gac_private.queue_order_email('firearm_'||new.shipment_status, new.id, interval '2 minutes');
 end if;
 return new;
exception when others then raise warning 'Order email was not queued: %', sqlerrm; return new;
end $f$;
create trigger gac_queue_firearm_order_email after update of status, shipment_status on public.gac_firearm_checkout_orders
 for each row execute function gac_private.queue_firearm_order_email();

create or replace function public.gac_claim_order_emails(p_limit integer default 20)
returns table(queue_id uuid, kind text, recipient text, is_test boolean, order_data jsonb)
language plpgsql security definer set search_path to '' as $f$
#variable_conflict use_column
declare
 q record; cfg gac_private.order_email_settings; s public.gac_store_orders; g public.gac_firearm_checkout_orders;
 v_ok boolean; v_to text; v_data jsonb;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service access required'; end if;
 select * into strict cfg from gac_private.order_email_settings where singleton;
 if not cfg.enabled then return; end if;
 update gac_private.order_email_queue t set status=case when t.attempt_count>=10 then 'failed' else 'pending' end, locked_until=null
  where t.status='processing' and t.locked_until<=clock_timestamp();
 for q in select t.queue_id, t.kind, t.order_id from gac_private.order_email_queue t
  where t.status='pending' and t.next_attempt_at<=clock_timestamp()
  order by t.created_at limit greatest(1, least(coalesce(p_limit,20),50)) for update skip locked
 loop
  v_ok:=false; v_to:=null; v_data:=null;
  if q.kind like 'store_%' then
   select * into s from public.gac_store_orders o where o.id=q.order_id;
   if found then
    v_ok:=case q.kind when 'store_confirmed' then s.payment_status='paid' and s.fulfillment_status<>'cancelled' when 'store_shipped' then s.fulfillment_status='shipped' else s.fulfillment_status='delivered' end;
    v_to:=s.customer_email;
    v_data:=jsonb_build_object('reference', case when s.customer_order_number is null and s.order_number !~ '^\d+$' then s.order_number else 'AK'||upper(left(replace(s.id::text,'-',''),12)) end,
     'items',s.items,'shipping_cents',s.shipping_cents,'tax_cents',s.tax_cents,'total_cents',s.total_cents,'shipping_address',s.shipping_address,
     'carrier',s.carrier,'tracking_number',s.tracking_number,'tracking_url',s.tracking_url);
   end if;
  else
   select * into g from public.gac_firearm_checkout_orders o where o.id=q.order_id;
   if found then
    v_ok:=case q.kind when 'firearm_received' then g.status='authorized_pending_review' when 'firearm_approved' then g.status='captured' when 'firearm_denied' then g.status='cancelled'
     when 'firearm_shipped' then g.status='captured' and g.shipment_status='shipped' else g.status='captured' and g.shipment_status='delivered' end;
    v_to:=g.buyer_email;
    v_data:=jsonb_build_object('reference',g.invoice_number,'firearm_name',g.firearm_name,'firearm_price_cents',g.firearm_price_cents,'shipping_cents',g.shipping_cents,'tax_cents',g.tax_cents,'total_cents',g.total_cents,
     'transfer_method',g.transfer_method,'destination_ffl_name',g.destination_ffl_name,'destination_ffl_city',g.destination_ffl_city,'destination_ffl_state',g.destination_ffl_state,'destination_ffl_phone',g.destination_ffl_phone,
     'carrier',g.carrier,'tracking_number',g.tracking_number,'tracking_url',g.tracking_url);
   end if;
  end if;
  if not cfg.live_mode then v_to:=cfg.test_recipient; end if;
  if not v_ok or coalesce(v_to,'') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
   update gac_private.order_email_queue t set status='skipped', last_error=case when v_ok then 'No valid email address' else 'Order changed before the email was sent' end where t.queue_id=q.queue_id;
   continue;
  end if;
  update gac_private.order_email_queue t set status='processing', attempt_count=t.attempt_count+1, locked_until=clock_timestamp()+interval '5 minutes', was_test=not cfg.live_mode where t.queue_id=q.queue_id;
  queue_id:=q.queue_id; kind:=q.kind; recipient:=v_to; is_test:=not cfg.live_mode; order_data:=v_data;
  return next;
 end loop;
end $f$;

create or replace function public.gac_finish_order_email(p_queue_id uuid, p_success boolean, p_error text default null)
returns void language plpgsql security definer set search_path to '' as $f$
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service access required'; end if;
 update gac_private.order_email_queue t set
  status=case when p_success then 'sent' when t.attempt_count>=10 then 'failed' else 'pending' end,
  sent_at=case when p_success then clock_timestamp() end, locked_until=null,
  next_attempt_at=case when p_success then t.next_attempt_at else clock_timestamp()+make_interval(secs=>least(3600,15*(2^least(t.attempt_count,8))::integer)) end,
  last_error=case when p_success then null else left(coalesce(p_error,'Email failed'),500) end
 where t.queue_id=p_queue_id and t.status='processing';
end $f$;

create or replace function gac_private.invoke_order_emails()
returns bigint language plpgsql security definer set search_path to '' as $f$
declare endpoint text; token text; request_id bigint;
begin
 if not exists (select 1 from gac_private.order_email_settings where enabled)
  or not exists (select 1 from gac_private.order_email_queue where (status='pending' and next_attempt_at<=clock_timestamp()) or (status='processing' and locked_until<=clock_timestamp())) then return null; end if;
 select replace(s.endpoint,'gac-payment-recovery','gac-order-emails') into strict endpoint from gac_private.payment_recovery_state s where singleton;
 select decrypted_secret into strict token from vault.decrypted_secrets where name='gac_payment_recovery_token';
 select net.http_post(url:=endpoint, headers:=jsonb_build_object('Content-Type','application/json','x-gac-recovery-token',token), body:='{}'::jsonb, timeout_milliseconds:=60000) into request_id;
 return request_id;
end $f$;

revoke all on function gac_private.queue_order_email(text,uuid,interval), gac_private.queue_store_order_email(), gac_private.queue_firearm_order_email(), gac_private.invoke_order_emails() from public, anon, authenticated, service_role;
revoke all on function public.gac_claim_order_emails(integer), public.gac_finish_order_email(uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.gac_claim_order_emails(integer), public.gac_finish_order_email(uuid,boolean,text) to service_role;
select cron.schedule('gac-order-emails','* * * * *','select gac_private.invoke_order_emails()');
notify pgrst,'reload schema';
