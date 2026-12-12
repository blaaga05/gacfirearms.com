-- Firearm checkout: FFL directory + verification, item classes, double-buy protection, hold/capture support.
-- Applied to the GAC Payment Sandbox first. Review before applying to the GAC Website (production).
-- Checkout stays CLOSED on production until an owner opens it (gac_firearm_checkout_pricing.checkout_enabled).

alter table public.gac_firearm_checkout_pricing add column if not exists checkout_enabled boolean not null default false;
alter table public.gac_firearm_checkout_pricing add column if not exists accepted_ffl_types text[] not null default array['01','07'];
alter table public.gac_firearm_checkout_pricing add column if not exists authorization_window_days integer not null default 7 check (authorization_window_days between 1 and 30);

alter table public.gac_firearm_inventory add column if not exists item_class text not null default 'standard';
alter table public.gac_firearm_inventory drop constraint if exists gac_firearm_inventory_item_class_chk;
alter table public.gac_firearm_inventory add constraint gac_firearm_inventory_item_class_chk check (item_class in ('standard','ffl_only','sot_nfa','pickup_only'));

create table if not exists public.gac_ffl_directory (
  license_number text primary key, license_type text, license_name text, business_name text,
  premise_street text, premise_city text, premise_state text, premise_zip text, phone text,
  expires date, list_month text, loaded_at timestamptz not null default now(), raw jsonb);
alter table public.gac_ffl_directory enable row level security;
revoke all on public.gac_ffl_directory from anon, authenticated;
grant all on public.gac_ffl_directory to service_role;

alter table public.gac_firearm_checkout_orders
  add column if not exists destination_ffl_number text, add column if not exists ffl_lookup_found boolean not null default false,
  add column if not exists ffl_license_copy_path text, add column if not exists ffl_review_status text not null default 'pending',
  add column if not exists ffl_reviewed_at timestamptz, add column if not exists ffl_reviewed_by uuid, add column if not exists access_hash text,
  add column if not exists buyer_user_id uuid, add column if not exists attention_note text, add column if not exists ffl_state_matches_residence boolean;
alter table public.gac_firearm_checkout_orders drop constraint if exists gac_fco_ffl_review_chk;
alter table public.gac_firearm_checkout_orders add constraint gac_fco_ffl_review_chk check (ffl_review_status in ('pending','verified','rejected'));

create or replace function public.gac_normalize_ffl(p text) returns text language sql immutable set search_path='' as $$
  select case when regexp_replace(upper(coalesce(p,'')),'[^A-Z0-9]','','g') ~ '^[0-9]{1}[0-9]{2}[0-9]{3}[0-9]{2}[0-9A-Z]{2}[0-9]{5}$'
    then (select substr(s,1,1)||'-'||substr(s,2,2)||'-'||substr(s,4,3)||'-'||substr(s,7,2)||'-'||substr(s,9,2)||'-'||substr(s,11,5)
          from (select regexp_replace(upper(p),'[^A-Z0-9]','','g') s) t) else null end $$;

create or replace function public.gac_ffl_lookup(p_number text) returns jsonb language sql stable security definer set search_path='' as $$
  select to_jsonb(d) - 'raw' from public.gac_ffl_directory d where d.license_number = public.gac_normalize_ffl(p_number) $$;
create or replace function public.gac_ffl_type_accepted(p_number text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select d.license_type = any (p.accepted_ffl_types) from public.gac_ffl_directory d, public.gac_firearm_checkout_pricing p
   where d.license_number=public.gac_normalize_ffl(p_number) and p.singleton=true), false) $$;

create or replace function public.gac_ffl_directory_load(p_rows jsonb, p_list_month text) returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into public.gac_ffl_directory(license_number,license_type,license_name,business_name,premise_street,premise_city,premise_state,premise_zip,phone,list_month,loaded_at,raw)
 select public.gac_normalize_ffl(x->>'n'), x->>'t', x->>'ln', x->>'bn', x->>'ps', x->>'pc', upper(x->>'st'), x->>'pz', x->>'ph', p_list_month, now(), null
 from jsonb_array_elements(p_rows) x where public.gac_normalize_ffl(x->>'n') is not null
 on conflict (license_number) do update set license_type=excluded.license_type, license_name=excluded.license_name, business_name=excluded.business_name,
   premise_street=excluded.premise_street, premise_city=excluded.premise_city, premise_state=excluded.premise_state, premise_zip=excluded.premise_zip,
   phone=excluded.phone, list_month=excluded.list_month, loaded_at=now();
 get diagnostics n = row_count; return n;
end $$;
create or replace function public.gac_ffl_directory_finish(p_list_month text) returns jsonb language plpgsql security definer set search_path='' as $$
declare kept int; removed int;
begin
 select count(*) into kept from public.gac_ffl_directory where list_month=p_list_month;
 if kept < 1000 then raise exception 'Load too small (%), old directory kept', kept; end if;
 delete from public.gac_ffl_directory where list_month is distinct from p_list_month;
 get diagnostics removed = row_count;
 return jsonb_build_object('loaded',kept,'removed',removed);
end $$;

create or replace function public.gac_begin_firearm_checkout_v2(
  p_firearm_id uuid, p_buyer_name text, p_buyer_email text, p_buyer_phone text, p_residence_state text,
  p_tax_state text, p_tax_jurisdiction text, p_transfer_method text, p_ffl_number text,
  p_ffl_name text, p_ffl_city text, p_ffl_state text, p_ffl_phone text, p_ffl_email text,
  p_eligible boolean, p_acknowledged boolean, p_access_hash text, p_buyer_user_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare item public.gac_firearm_inventory%rowtype; pricing public.gac_firearm_checkout_pricing%rowtype;
 rate jsonb; shipping integer; tax integer; total integer; inv text; fnum text; dir jsonb; ffl_hit boolean:=false;
 f_name text; f_city text; f_state text; f_phone text;
begin
 if not coalesce(p_eligible,false) or not coalesce(p_acknowledged,false) then raise exception 'Buyer acknowledgments are required'; end if;
 if p_transfer_method not in ('local_pickup','destination_ffl') then raise exception 'Invalid transfer method'; end if;
 if trim(coalesce(p_buyer_name,''))='' or length(p_buyer_name)>160 or length(coalesce(p_buyer_email,''))>254 or length(coalesce(p_buyer_phone,''))>40 then raise exception 'Invalid buyer details'; end if;
 if p_residence_state !~ '^[A-Z]{2}$' or p_tax_state !~ '^[A-Z]{2}$' then raise exception 'Invalid destination'; end if;
 if p_access_hash is null or p_access_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid order access'; end if;
 select * into pricing from public.gac_firearm_checkout_pricing where singleton=true;
 if not coalesce(pricing.checkout_enabled,false) then raise exception 'Firearm checkout is not open yet'; end if;
 select * into item from public.gac_firearm_inventory where fastbound_item_id=p_firearm_id and published and is_available and price_cents is not null for update;
 if not found then raise exception 'This firearm is no longer available'; end if;
 if item.item_class='sot_nfa' then raise exception 'This item requires an order review request'; end if;
 if p_transfer_method='destination_ffl' and item.item_class='pickup_only' then raise exception 'This item is available for local pickup only'; end if;
 if p_transfer_method='local_pickup' and item.item_class='ffl_only' then raise exception 'This item must ship to a licensed dealer'; end if;
 if exists (select 1 from public.gac_firearm_checkout_orders o where o.firearm_item_id=item.fastbound_item_id and (o.status in ('authorized_pending_review','capture_processing','void_processing') or (o.status='pending_authorization' and o.created_at > now()-interval '45 minutes'))) then
   raise exception 'This firearm is currently being purchased by another buyer'; end if;
 f_name:=trim(coalesce(p_ffl_name,'')); f_city:=trim(coalesce(p_ffl_city,'')); f_state:=upper(trim(coalesce(p_ffl_state,''))); f_phone:=trim(coalesce(p_ffl_phone,''));
 if p_transfer_method='destination_ffl' then
   fnum := public.gac_normalize_ffl(p_ffl_number);
   if fnum is null then raise exception 'Enter a valid 15-character FFL number'; end if;
   dir := public.gac_ffl_lookup(fnum);
   if dir is not null then
     if not (dir->>'license_type' = any (pricing.accepted_ffl_types)) then raise exception 'This license type cannot receive shipments here'; end if;
     ffl_hit:=true;
     f_name := coalesce(nullif(dir->>'business_name',''),dir->>'license_name');
     f_city := dir->>'premise_city'; f_state := upper(dir->>'premise_state'); f_phone := coalesce(nullif(dir->>'phone',''),f_phone);
   end if;
   if f_name='' or f_city='' or f_state !~ '^[A-Z]{2}$' or f_phone='' then raise exception 'Receiving FFL details are required'; end if;
 end if;
 rate := (select x from jsonb_array_elements(pricing.tax_rates) x where upper(x->>'state')=p_tax_state and lower(trim(x->>'jurisdiction'))=lower(trim(p_tax_jurisdiction)) limit 1);
 if rate is null then raise exception 'No tax rate is configured for this destination'; end if;
 shipping := case when p_transfer_method='destination_ffl' then pricing.shipping_cents else 0 end;
 tax := round((item.price_cents + case when coalesce((rate->>'taxShipping')::boolean,false) then shipping else 0 end) * coalesce((rate->>'rateBps')::numeric,0) / 10000)::integer;
 total := item.price_cents+shipping+tax;
 inv := 'GAF'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,20));
 insert into public.gac_firearm_checkout_orders(invoice_number,firearm_item_id,firearm_name,firearm_price_cents,shipping_cents,tax_cents,total_cents,tax_state,tax_jurisdiction,transfer_method,buyer_name,buyer_email,buyer_phone,residence_state,destination_ffl_name,destination_ffl_city,destination_ffl_state,destination_ffl_phone,destination_ffl_email,buyer_affirms_eligibility,buyer_acknowledges_review,destination_ffl_number,ffl_lookup_found,access_hash,buyer_user_id,ffl_state_matches_residence)
 values(inv,item.fastbound_item_id,concat_ws(' ',item.manufacturer,item.model,item.caliber),item.price_cents,shipping,tax,total,p_tax_state,trim(p_tax_jurisdiction),p_transfer_method,trim(p_buyer_name),lower(trim(p_buyer_email)),trim(p_buyer_phone),p_residence_state,f_name,f_city,f_state,f_phone,coalesce(lower(trim(p_ffl_email)),''),p_eligible,p_acknowledged,fnum,ffl_hit,p_access_hash,p_buyer_user_id,
   case when p_transfer_method='destination_ffl' then f_state=p_residence_state else null end);
 return jsonb_build_object('invoice',inv,'amount_cents',total,'ffl_found',ffl_hit,'ffl_name',f_name,'ffl_city',f_city,'ffl_state',f_state);
end $$;

create or replace function public.gac_expire_firearm_checkouts() returns jsonb language plpgsql security definer set search_path='' as $$
declare a int; b int;
begin
 update public.gac_firearm_checkout_orders set status='expired', updated_at=now(), resolved_at=now(), resolution_note='Checkout abandoned'
  where status='pending_authorization' and created_at < now()-interval '45 minutes';
 get diagnostics a = row_count;
 update public.gac_firearm_checkout_orders set attention_note='Authorization window lapsed - verify with Authorize.net', updated_at=now()
  where status='authorized_pending_review' and authorization_expires_at<=now() and attention_note is null;
 get diagnostics b = row_count;
 return jsonb_build_object('expired',a,'lapsed_flagged',b);
end $$;

create or replace function public.gac_owner_review_ffl(p_order uuid, p_decision text, p_note text default null) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 if p_decision not in ('verified','rejected') then raise exception 'Invalid decision'; end if;
 update public.gac_firearm_checkout_orders set ffl_review_status=p_decision, ffl_reviewed_at=now(), ffl_reviewed_by=auth.uid(), attention_note=coalesce(p_note,attention_note), updated_at=now() where id=p_order;
 if not found then raise exception 'Order not found'; end if;
end $$;
create or replace function public.gac_owner_firearm_checkout_order_review(p_order uuid, p_decision text) returns void language plpgsql security definer set search_path='' as $$
begin perform public.gac_owner_review_ffl(p_order, p_decision, null); end $$;

-- approve now requires a verified receiving dealer
create or replace function public.gac_claim_firearm_resolution(p_order uuid, p_action text, p_owner uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.gac_firearm_checkout_orders%rowtype;
begin
 if not exists(select 1 from gac_private.owners where user_id=p_owner) then raise exception 'Owner access required'; end if;
 if p_action not in ('approve','deny') then raise exception 'Invalid resolution'; end if;
 if p_action='approve' and exists(select 1 from public.gac_firearm_checkout_orders where id=p_order and transfer_method='destination_ffl' and ffl_review_status<>'verified') then
   raise exception 'Verify the receiving FFL before approving'; end if;
 update public.gac_firearm_checkout_orders set status=case when p_action='approve' then 'capture_processing' else 'void_processing' end,updated_at=now()
  where id=p_order and status='authorized_pending_review' and authorization_expires_at>now() returning * into o;
 if not found then raise exception 'Order is not awaiting review or authorization expired'; end if;
 return to_jsonb(o);
end $$;

create or replace function public.gac_firearm_order_status(p_invoice text, p_access_hash text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('invoice',invoice_number,'firearm',firearm_name,'status',status,'total_cents',total_cents,'transfer_method',transfer_method,
   'ffl_name',destination_ffl_name,'ffl_city',destination_ffl_city,'ffl_state',destination_ffl_state,'ffl_review_status',ffl_review_status,'created_at',created_at)
 from public.gac_firearm_checkout_orders where invoice_number=p_invoice and access_hash=p_access_hash $$;
create or replace function public.gac_firearm_order_for_payment(p_invoice text, p_access_hash text) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('invoice',invoice_number,'name',firearm_name,'price_cents',firearm_price_cents,'shipping_cents',shipping_cents,'tax_cents',tax_cents,'total_cents',total_cents,'email',buyer_email,'status',status,'tax_jurisdiction',tax_jurisdiction)
 from public.gac_firearm_checkout_orders where invoice_number=p_invoice and access_hash=p_access_hash and status='pending_authorization' $$;
create or replace function public.gac_cancel_firearm_checkout(p_invoice text, p_access_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare n int;
begin
 update public.gac_firearm_checkout_orders set status='cancelled', resolved_at=now(), updated_at=now(), resolution_note='Cancelled by buyer before payment'
  where invoice_number=p_invoice and access_hash=p_access_hash and status='pending_authorization';
 get diagnostics n=row_count; return jsonb_build_object('cancelled', n=1);
end $$;
create or replace function public.gac_firearm_checkout_rate_ok(p_email text) returns boolean language sql stable security definer set search_path='' as $$
 select count(*) < 5 from public.gac_firearm_checkout_orders where buyer_email=lower(trim(p_email)) and created_at > now()-interval '1 hour' $$;
create or replace function public.gac_firearm_checkout_enabled() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select checkout_enabled from public.gac_firearm_checkout_pricing where singleton=true),false) $$;

-- the window is configurable (default 7 days); confirm the real hold length with Authorize.net / your processor
create or replace function public.gac_record_firearm_authorization(p_invoice text, p_transaction text, p_amount_cents integer, p_transaction_type text, p_response_code text, p_transaction_status text) returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.gac_firearm_checkout_orders%rowtype;
begin
 select * into o from public.gac_firearm_checkout_orders where invoice_number=p_invoice for update;
 if not found then return jsonb_build_object('outcome','orphan'); end if;
 if p_transaction_type<>'authOnlyTransaction' or p_response_code<>'1' or p_amount_cents<>o.total_cents then
  update public.gac_firearm_checkout_orders set status='authorization_failed',updated_at=now() where id=o.id and status='pending_authorization';
  return jsonb_build_object('outcome','mismatch');
 end if;
 if o.status='authorized_pending_review' and o.transaction_id=p_transaction then return jsonb_build_object('outcome','authorized'); end if;
 if o.status<>'pending_authorization' then return jsonb_build_object('outcome','late'); end if;
 update public.gac_firearm_checkout_orders set status='authorized_pending_review',transaction_id=p_transaction,
   authorization_expires_at=now()+make_interval(days=>(select authorization_window_days from public.gac_firearm_checkout_pricing where singleton=true)),updated_at=now() where id=o.id;
 return jsonb_build_object('outcome','authorized');
end $$;

-- records a hold and says whether the gateway hold must be released right away
create or replace function public.gac_observe_firearm_authorization(p_invoice text, p_transaction text, p_amount_cents integer, p_transaction_type text, p_response_code text, p_transaction_status text) returns jsonb language plpgsql security definer set search_path='' as $$
declare res jsonb; oc text; held text;
begin
 res := public.gac_record_firearm_authorization(p_invoice,p_transaction,p_amount_cents,p_transaction_type,p_response_code,p_transaction_status);
 oc := res->>'outcome';
 select transaction_id into held from public.gac_firearm_checkout_orders where invoice_number=p_invoice;
 return jsonb_build_object('outcome',oc,
   'void', (oc in ('orphan','mismatch') and p_transaction_type='authOnlyTransaction' and p_response_code='1' and coalesce(held,'')<>p_transaction)
        or (oc='late' and coalesce(held,'')<>p_transaction and p_transaction_type='authOnlyTransaction' and p_response_code='1'));
end $$;

create or replace function public.gac_firearm_checkout_item(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',i.fastbound_item_id,'name',concat_ws(' ',i.manufacturer,i.model),'caliber',i.caliber,'type',i.firearm_type,'condition',i.condition,
   'price_cents',i.price_cents,'photo_path',i.photo_path,'item_class',i.item_class,'shipping_cents',p.shipping_cents,
   'tax_rates',(select coalesce(jsonb_agg(jsonb_build_object('state',x->>'state','jurisdiction',x->>'jurisdiction','rateBps',coalesce((x->>'rateBps')::int,0),'taxShipping',coalesce((x->>'taxShipping')::boolean,false))),'[]'::jsonb) from jsonb_array_elements(p.tax_rates) x),
   'busy',exists(select 1 from public.gac_firearm_checkout_orders o where o.firearm_item_id=i.fastbound_item_id and (o.status in ('authorized_pending_review','capture_processing','void_processing') or (o.status='pending_authorization' and o.created_at>now()-interval '45 minutes'))))
 from public.gac_firearm_inventory i, public.gac_firearm_checkout_pricing p
 where i.fastbound_item_id=p_id and i.published and i.is_available and i.price_cents is not null and p.singleton=true $$;

create or replace function public.gac_owner_firearm_checkout_orders() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
   select id, invoice_number, firearm_name, firearm_price_cents, shipping_cents, tax_cents, total_cents, status, transfer_method,
          buyer_name, buyer_email, buyer_phone, residence_state, tax_state, tax_jurisdiction,
          destination_ffl_number, destination_ffl_name, destination_ffl_city, destination_ffl_state, destination_ffl_phone, destination_ffl_email,
          ffl_lookup_found, ffl_review_status, ffl_state_matches_residence, attention_note, authorization_expires_at, created_at, resolved_at, resolution_note
   from public.gac_firearm_checkout_orders where status <> 'expired' order by created_at desc limit 100) x), '[]'::jsonb);
end $$;
create or replace function public.gac_owner_firearm_checkout_settings() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.gac_firearm_checkout_pricing%rowtype;
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 select * into p from public.gac_firearm_checkout_pricing where singleton=true;
 return jsonb_build_object('enabled',p.checkout_enabled,'accepted_ffl_types',p.accepted_ffl_types,'authorization_window_days',p.authorization_window_days,
   'tax_rate_count',jsonb_array_length(p.tax_rates),'directory_count',(select count(*) from public.gac_ffl_directory),'directory_loaded_at',(select max(loaded_at) from public.gac_ffl_directory));
end $$;
create or replace function public.gac_owner_set_firearm_checkout(p_enabled boolean, p_window_days integer default null) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.gac_is_owner() then raise exception 'Owner access required'; end if;
 if p_enabled and (select jsonb_array_length(tax_rates) from public.gac_firearm_checkout_pricing where singleton=true)=0 then raise exception 'Add at least one destination tax rate before opening checkout'; end if;
 if p_enabled and (select count(*) from public.gac_ffl_directory)<1000 then raise exception 'Upload the ATF FFL list before opening checkout'; end if;
 update public.gac_firearm_checkout_pricing set checkout_enabled=p_enabled, authorization_window_days=coalesce(p_window_days,authorization_window_days), updated_at=now(), updated_by=auth.uid() where singleton=true;
end $$;

-- permissions: server-side functions are service_role only; owner functions are authenticated (each checks the owner itself)
do $$
declare f text;
begin
 foreach f in array array[
  'gac_ffl_lookup(text)','gac_ffl_type_accepted(text)','gac_ffl_directory_load(jsonb,text)','gac_ffl_directory_finish(text)',
  'gac_begin_firearm_checkout_v2(uuid,text,text,text,text,text,text,text,text,text,text,text,text,text,boolean,boolean,text,uuid)',
  'gac_expire_firearm_checkouts()','gac_firearm_order_status(text,text)','gac_firearm_order_for_payment(text,text)','gac_cancel_firearm_checkout(text,text)',
  'gac_firearm_checkout_rate_ok(text)','gac_firearm_checkout_enabled()','gac_observe_firearm_authorization(text,text,integer,text,text,text)','gac_firearm_checkout_item(uuid)'] loop
  execute format('revoke all on function public.%s from public, anon, authenticated', f);
  execute format('grant execute on function public.%s to service_role', f);
 end loop;
 foreach f in array array['gac_owner_review_ffl(uuid,text,text)','gac_owner_firearm_checkout_order_review(uuid,text)','gac_owner_firearm_checkout_orders()','gac_owner_firearm_checkout_settings()','gac_owner_set_firearm_checkout(boolean,integer)'] loop
  execute format('revoke all on function public.%s from public, anon', f);
  execute format('grant execute on function public.%s to authenticated', f);
 end loop;
end $$;
