-- Short order and receipt codes: 3 random letters + 3 random digits (e.g. KTR482), assigned automatically by the database.
-- One shared list keeps a code from ever being used twice across store orders, firearm orders and sales receipts.
-- Vowels and Y are left out so a random code can never spell a word. Orders and receipts made before this keep the number
-- the customer already has. The Authorize.net invoice reference is unchanged, so payment matching is not affected.
create table if not exists gac_private.reference_codes (
 code text primary key check (code ~ '^[A-Z]{3}[0-9]{3}$'),
 source text not null,
 created_at timestamptz not null default clock_timestamp()
);
alter table gac_private.reference_codes enable row level security;
revoke all on gac_private.reference_codes from public, anon, authenticated, service_role;

alter table public.gac_store_orders add column if not exists reference_code text unique;
alter table public.gac_firearm_checkout_orders add column if not exists reference_code text unique;
alter table gac_private.owner_receipts add column if not exists reference_code text unique;

create or replace function gac_private.assign_reference_code()
returns trigger language plpgsql volatile security definer set search_path to '' as $f$
declare letters constant text := 'BCDFGHJKLMNPQRSTVWXZ'; v text; saved text; tries integer := 0;
begin
 if tg_op = 'UPDATE' then new.reference_code := old.reference_code; return new; end if;
 loop
  select string_agg(substr(letters, 1 + floor(random() * 20)::integer, 1), '') into v from generate_series(1, 3);
  v := v || lpad(floor(random() * 1000)::integer::text, 3, '0');
  saved := null;
  insert into gac_private.reference_codes(code, source) values (v, tg_table_name) on conflict do nothing returning code into saved;
  exit when saved is not null;
  tries := tries + 1;
  -- Never block a paid order over a code: after 50 collisions fall back to the old number.
  if tries >= 50 then new.reference_code := null; return new; end if;
 end loop;
 new.reference_code := v;
 return new;
end $f$;
revoke all on function gac_private.assign_reference_code() from public, anon, authenticated, service_role;

drop trigger if exists assign_reference_code on public.gac_store_orders;
create trigger assign_reference_code before insert or update of reference_code on public.gac_store_orders for each row execute function gac_private.assign_reference_code();
drop trigger if exists assign_reference_code on public.gac_firearm_checkout_orders;
create trigger assign_reference_code before insert or update of reference_code on public.gac_firearm_checkout_orders for each row execute function gac_private.assign_reference_code();
drop trigger if exists assign_reference_code on gac_private.owner_receipts;
create trigger assign_reference_code before insert or update of reference_code on gac_private.owner_receipts for each row execute function gac_private.assign_reference_code();

-- Sales receipts: show and search the new code.
create or replace function gac_private.receipt_json(r gac_private.owner_receipts)
returns jsonb language sql immutable set search_path to '' as $f$
 select jsonb_build_object('id', r.id, 'reference', coalesce(r.reference_code, 'R-' || lpad(r.receipt_seq::text, 4, '0')), 'sale_date', r.sale_date, 'customer_name', r.customer_name,
  'customer_email', r.customer_email, 'items', r.items, 'subtotal_cents', r.subtotal_cents, 'tax_bps', r.tax_bps, 'tax_cents', r.tax_cents,
  'total_cents', r.total_cents, 'payment_method', r.payment_method, 'note', r.note, 'created_at', r.created_at, 'emailed_at', r.emailed_at)
$f$;

create or replace function public.gac_owner_receipts(p_search text default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare s text := nullif(lower(btrim(coalesce(p_search,''))),'');
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(gac_private.receipt_json(r) order by r.receipt_seq desc) from (
  select * from gac_private.owner_receipts r
  where s is null or lower(coalesce(r.customer_name,'') || ' ' || coalesce(r.customer_email,'') || ' ' || coalesce(r.reference_code, 'r-' || lpad(r.receipt_seq::text,4,'0')) || ' ' || r.items::text) like '%' || s || '%'
  order by r.receipt_seq desc limit greatest(1, least(coalesce(p_limit,50),200))) r), '[]'::jsonb);
end $f$;

-- Emails use the new code.
create or replace function public.gac_claim_order_emails(p_limit integer default 20)
returns table(queue_id uuid, kind text, recipient text, is_test boolean, order_data jsonb)
language plpgsql security definer set search_path to '' as $f$
#variable_conflict use_column
declare
 q record; cfg gac_private.order_email_settings; s public.gac_store_orders; g public.gac_firearm_checkout_orders; rc gac_private.owner_receipts;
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
  if q.kind='manual_receipt' then
   select * into rc from gac_private.owner_receipts r where r.id=q.order_id;
   if found then v_ok:=true; v_to:=rc.customer_email; v_data:=gac_private.receipt_json(rc); end if;
  elsif q.kind like 'store_%' then
   select * into s from public.gac_store_orders o where o.id=q.order_id;
   if found then
    v_ok:=case q.kind when 'store_confirmed' then s.payment_status='paid' and s.fulfillment_status<>'cancelled' when 'store_shipped' then s.fulfillment_status='shipped' else s.fulfillment_status='delivered' end;
    v_to:=s.customer_email;
    v_data:=jsonb_build_object('reference', case when s.reference_code is not null then s.reference_code when s.customer_order_number is null and s.order_number !~ '^\d+$' then s.order_number else 'AK'||upper(left(replace(s.id::text,'-',''),12)) end,
     'items',s.items,'shipping_cents',s.shipping_cents,'tax_cents',s.tax_cents,'total_cents',s.total_cents,'shipping_address',s.shipping_address,
     'carrier',s.carrier,'tracking_number',s.tracking_number,'tracking_url',s.tracking_url,'paid_at',s.created_at);
   end if;
  else
   select * into g from public.gac_firearm_checkout_orders o where o.id=q.order_id;
   if found then
    v_ok:=case q.kind when 'firearm_received' then g.status='authorized_pending_review' when 'firearm_approved' then g.status='captured' when 'firearm_denied' then g.status='cancelled'
     when 'firearm_shipped' then g.status='captured' and g.shipment_status='shipped' else g.status='captured' and g.shipment_status='delivered' end;
    v_to:=g.buyer_email;
    v_data:=jsonb_build_object('reference',coalesce(g.reference_code,g.invoice_number),'firearm_name',g.firearm_name,'firearm_price_cents',g.firearm_price_cents,'shipping_cents',g.shipping_cents,'tax_cents',g.tax_cents,'total_cents',g.total_cents,
     'transfer_method',g.transfer_method,'destination_ffl_name',g.destination_ffl_name,'destination_ffl_city',g.destination_ffl_city,'destination_ffl_state',g.destination_ffl_state,'destination_ffl_phone',g.destination_ffl_phone,
     'carrier',g.carrier,'tracking_number',g.tracking_number,'tracking_url',g.tracking_url,'paid_at',coalesce(g.resolved_at,g.updated_at));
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

-- Firearm order page and owner list.
create or replace function public.gac_firearm_order_status(p_invoice text, p_access_hash text)
returns jsonb language sql stable security definer set search_path to '' as $f$
 select jsonb_build_object('invoice',invoice_number,'reference',coalesce(reference_code,invoice_number),'firearm',firearm_name,'status',status,'total_cents',total_cents,'transfer_method',transfer_method,
   'ffl_name',destination_ffl_name,'ffl_city',destination_ffl_city,'ffl_state',destination_ffl_state,'ffl_review_status',ffl_review_status,'created_at',created_at)
 from public.gac_firearm_checkout_orders where invoice_number=p_invoice and access_hash=p_access_hash $f$;

create or replace function public.gac_owner_firearm_checkout_orders()
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
   select id, invoice_number, reference_code, firearm_name, firearm_price_cents, shipping_cents, tax_cents, total_cents, status, transfer_method,
          buyer_name, buyer_email, buyer_phone, residence_state, tax_state, tax_jurisdiction,
          destination_ffl_number, destination_ffl_name, destination_ffl_city, destination_ffl_state, destination_ffl_phone, destination_ffl_email,
          ffl_lookup_found, ffl_review_status, ffl_state_matches_residence, attention_note, authorization_expires_at, created_at, resolved_at, resolution_note,
          carrier, tracking_number, tracking_url, shipment_status, shipped_at, delivered_at
   from public.gac_firearm_checkout_orders where status <> 'expired' order by created_at desc limit 100) x), '[]'::jsonb);
end $f$;

-- Owner phone alerts use the same code.
create or replace function gac_private.queue_paid_merch_order_push()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
 if new.payment_status='paid' then
  perform gac_private.enqueue_owner_order_push('merch_order',new.id,'Merchandise order',coalesce(new.reference_code,new.order_number));
 end if;
 return new;
end $f$;
create or replace function gac_private.queue_authorized_firearm_order_push()
returns trigger language plpgsql security definer set search_path to '' as $f$
begin
 if old.status is distinct from new.status and new.status='authorized_pending_review' then
  perform gac_private.enqueue_owner_order_push('firearm_checkout',new.id,new.firearm_name,coalesce(new.reference_code,new.invoice_number));
 end if;
 return new;
end $f$;

-- Owner switch for customer order and receipt emails. Call with no value to read it.
-- Turning it off drops emails still waiting, so turning it back on never sends old ones.
create or replace function public.gac_owner_order_emails(p_enabled boolean default null)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare c gac_private.order_email_settings;
begin
 if auth.uid() is null or not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 if p_enabled is not null then
  update gac_private.order_email_settings set enabled=p_enabled, updated_at=clock_timestamp() where singleton;
  if not p_enabled then update gac_private.order_email_queue set status='skipped', last_error='Emails were turned off' where status='pending'; end if;
 end if;
 select * into strict c from gac_private.order_email_settings where singleton;
 return jsonb_build_object('enabled',c.enabled,'live_mode',c.live_mode,'test_recipient',c.test_recipient);
end $f$;
revoke all on function public.gac_owner_order_emails(boolean) from public, anon;
grant execute on function public.gac_owner_order_emails(boolean) to authenticated;
notify pgrst,'reload schema';
