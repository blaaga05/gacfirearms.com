-- Owner receipts for sales made outside the website (in person, at a show, etc.), plus receipt wording in order emails.
-- Receipts are owner-only. Emailing one uses the same order-email queue, so test mode sends it to the owner instead.
create table if not exists gac_private.owner_receipts (
 id uuid primary key default gen_random_uuid(),
 receipt_seq bigint generated always as identity unique,
 sale_date date not null,
 customer_name text check (customer_name is null or char_length(customer_name) <= 120),
 customer_email text check (customer_email is null or customer_email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
 items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
 subtotal_cents integer not null check (subtotal_cents >= 0),
 tax_bps integer not null default 0 check (tax_bps between 0 and 2000),
 tax_cents integer not null check (tax_cents >= 0),
 total_cents integer not null check (total_cents >= 0),
 payment_method text not null check (payment_method in ('cash','card','check','other')),
 note text check (note is null or char_length(note) <= 500),
 created_at timestamptz not null default clock_timestamp(),
 emailed_at timestamptz
);
alter table gac_private.owner_receipts enable row level security;
revoke all on gac_private.owner_receipts from public, anon, authenticated, service_role;

alter table gac_private.order_email_queue drop constraint if exists order_email_queue_kind_check;
alter table gac_private.order_email_queue add constraint order_email_queue_kind_check check (kind in ('store_confirmed','store_shipped','store_delivered','firearm_received','firearm_approved','firearm_denied','firearm_shipped','firearm_delivered','manual_receipt'));

create or replace function gac_private.receipt_json(r gac_private.owner_receipts)
returns jsonb language sql immutable set search_path to '' as $f$
 select jsonb_build_object('id', r.id, 'reference', 'R-' || lpad(r.receipt_seq::text, 4, '0'), 'sale_date', r.sale_date, 'customer_name', r.customer_name,
  'customer_email', r.customer_email, 'items', r.items, 'subtotal_cents', r.subtotal_cents, 'tax_bps', r.tax_bps, 'tax_cents', r.tax_cents,
  'total_cents', r.total_cents, 'payment_method', r.payment_method, 'note', r.note, 'created_at', r.created_at, 'emailed_at', r.emailed_at)
$f$;

-- Queue (or re-send) the receipt email. Returns false when order emails are turned off.
create or replace function gac_private.queue_receipt_email(p_id uuid)
returns boolean language plpgsql security definer set search_path to '' as $f$
begin
 if not exists (select 1 from gac_private.order_email_settings where enabled) then return false; end if;
 insert into gac_private.order_email_queue(kind, order_id) values ('manual_receipt', p_id)
 on conflict (kind, order_id) do update set status='pending', attempt_count=0, last_error=null, locked_until=null, next_attempt_at=clock_timestamp(), sent_at=null;
 return true;
end $f$;

-- Server computes every total from the items so the printed and emailed numbers always agree.
create or replace function public.gac_owner_save_receipt(p_sale_date date, p_customer_name text, p_customer_email text, p_items jsonb,
 p_tax_bps integer, p_payment_method text, p_note text, p_send_email boolean)
returns jsonb language plpgsql security definer set search_path to '' as $f$
declare clean jsonb := '[]'::jsonb; i jsonb; q integer; u integer; nm text; sub bigint := 0; tax integer; r gac_private.owner_receipts; queued boolean := false; em text;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 if p_sale_date is null or p_sale_date > (now() at time zone 'America/New_York')::date + 1 then raise exception 'Choose the sale date'; end if;
 if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Add at least one item (50 at most)'; end if;
 for i in select * from jsonb_array_elements(p_items) loop
  nm := btrim(coalesce(i->>'name',''));
  q := nullif(i->>'quantity','')::integer; u := nullif(i->>'unit_cents','')::integer;
  if char_length(nm) not between 1 and 160 then raise exception 'Every item needs a name (160 characters at most)'; end if;
  if q is null or q not between 1 and 999 then raise exception 'Quantity must be 1 to 999 for %', nm; end if;
  if u is null or u not between 0 and 10000000 then raise exception 'Enter a price for %', nm; end if;
  clean := clean || jsonb_build_object('name', nm, 'quantity', q, 'unit_cents', u);
  sub := sub + q::bigint * u;
 end loop;
 if sub > 100000000 then raise exception 'Receipt total is too large'; end if;
 if coalesce(p_tax_bps,0) not between 0 and 2000 then raise exception 'Tax rate must be 0%% to 20%%'; end if;
 if p_payment_method not in ('cash','card','check','other') then raise exception 'Choose how it was paid'; end if;
 em := nullif(lower(btrim(coalesce(p_customer_email,''))),'');
 if em is not null and em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Check the customer email address'; end if;
 if p_send_email and em is null then raise exception 'Enter the customer email to send the receipt'; end if;
 tax := round(sub * coalesce(p_tax_bps,0) / 10000.0);
 insert into gac_private.owner_receipts(sale_date, customer_name, customer_email, items, subtotal_cents, tax_bps, tax_cents, total_cents, payment_method, note)
 values (p_sale_date, nullif(btrim(coalesce(p_customer_name,'')),''), em, clean, sub, coalesce(p_tax_bps,0), tax, sub + tax, p_payment_method, nullif(btrim(coalesce(p_note,'')),''))
 returning * into r;
 if p_send_email then queued := gac_private.queue_receipt_email(r.id); end if;
 return gac_private.receipt_json(r) || jsonb_build_object('email_queued', queued);
end $f$;

create or replace function public.gac_owner_receipts(p_search text default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path to '' as $f$
declare s text := nullif(lower(btrim(coalesce(p_search,''))),'');
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(gac_private.receipt_json(r) order by r.receipt_seq desc) from (
  select * from gac_private.owner_receipts r
  where s is null or lower(coalesce(r.customer_name,'') || ' ' || coalesce(r.customer_email,'') || ' r-' || lpad(r.receipt_seq::text,4,'0') || ' ' || r.items::text) like '%' || s || '%'
  order by r.receipt_seq desc limit greatest(1, least(coalesce(p_limit,50),200))) r), '[]'::jsonb);
end $f$;

create or replace function public.gac_owner_email_receipt(p_id uuid, p_email text default null)
returns boolean language plpgsql security definer set search_path to '' as $f$
declare em text := nullif(lower(btrim(coalesce(p_email,''))),'');
begin
 if not public.gac_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 if em is not null then
  if em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Check the customer email address'; end if;
  update gac_private.owner_receipts set customer_email = em where id = p_id;
 end if;
 if not exists (select 1 from gac_private.owner_receipts where id = p_id and customer_email is not null) then raise exception 'Add the customer email first'; end if;
 return gac_private.queue_receipt_email(p_id);
end $f$;

revoke all on function gac_private.receipt_json(gac_private.owner_receipts), gac_private.queue_receipt_email(uuid) from public, anon, authenticated, service_role;
revoke all on function public.gac_owner_save_receipt(date,text,text,jsonb,integer,text,text,boolean), public.gac_owner_receipts(text,integer), public.gac_owner_email_receipt(uuid,text) from public, anon;
grant execute on function public.gac_owner_save_receipt(date,text,text,jsonb,integer,text,text,boolean), public.gac_owner_receipts(text,integer), public.gac_owner_email_receipt(uuid,text) to authenticated;

-- Claim: adds paid_at to store/firearm emails (for the receipt date) and the manual_receipt kind.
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
    v_data:=jsonb_build_object('reference', case when s.customer_order_number is null and s.order_number !~ '^\d+$' then s.order_number else 'AK'||upper(left(replace(s.id::text,'-',''),12)) end,
     'items',s.items,'shipping_cents',s.shipping_cents,'tax_cents',s.tax_cents,'total_cents',s.total_cents,'shipping_address',s.shipping_address,
     'carrier',s.carrier,'tracking_number',s.tracking_number,'tracking_url',s.tracking_url,'paid_at',s.created_at);
   end if;
  else
   select * into g from public.gac_firearm_checkout_orders o where o.id=q.order_id;
   if found then
    v_ok:=case q.kind when 'firearm_received' then g.status='authorized_pending_review' when 'firearm_approved' then g.status='captured' when 'firearm_denied' then g.status='cancelled'
     when 'firearm_shipped' then g.status='captured' and g.shipment_status='shipped' else g.status='captured' and g.shipment_status='delivered' end;
    v_to:=g.buyer_email;
    v_data:=jsonb_build_object('reference',g.invoice_number,'firearm_name',g.firearm_name,'firearm_price_cents',g.firearm_price_cents,'shipping_cents',g.shipping_cents,'tax_cents',g.tax_cents,'total_cents',g.total_cents,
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

-- Mark receipts emailed once the email actually sends.
create or replace function public.gac_finish_order_email(p_queue_id uuid, p_success boolean, p_error text default null)
returns void language plpgsql security definer set search_path to '' as $f$
declare k text; oid uuid;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service access required'; end if;
 update gac_private.order_email_queue t set
  status=case when p_success then 'sent' when t.attempt_count>=10 then 'failed' else 'pending' end,
  sent_at=case when p_success then clock_timestamp() end, locked_until=null,
  next_attempt_at=case when p_success then t.next_attempt_at else clock_timestamp()+make_interval(secs=>least(3600,15*(2^least(t.attempt_count,8))::integer)) end,
  last_error=case when p_success then null else left(coalesce(p_error,'Email failed'),500) end
 where t.queue_id=p_queue_id and t.status='processing' returning t.kind, t.order_id into k, oid;
 if p_success and k='manual_receipt' then update gac_private.owner_receipts set emailed_at=clock_timestamp() where id=oid; end if;
end $f$;
notify pgrst,'reload schema';
