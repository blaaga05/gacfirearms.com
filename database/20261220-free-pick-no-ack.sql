-- Free picks no longer need the purchase acknowledgment checkbox (nothing is purchased).
-- The order's acknowledgment is left empty unless the app sends one.
create or replace function public.gac_claim_free_pick(p_id uuid,p_numbers integer[],p_acknowledgment text)
returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; p public.gac_profiles; nums integer[]; x integer; oid uuid; ack text:=nullif(btrim(coalesce(p_acknowledgment,'')),'');
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode='42501'; end if;
  select * into r from gac_private.payment_requests where id=p_id and member_id=auth.uid() for update;
  if not found or r.amount_cents<>0 or r.number_mode<>'member' then raise exception 'Free pick not found'; end if;
  if r.status='paid' and r.order_id is not null then
    return jsonb_build_object('id',r.id,'numbers',r.numbers,'order_id',r.order_id,'already',true);
  end if;
  if r.status<>'open' then raise exception 'This free pick is no longer open'; end if;
  select * into strict p from public.gac_profiles where user_id=r.member_id;
  if p.status<>'active' then raise exception 'Active membership required' using errcode='42501'; end if;
  select * into strict c from public.gac_collections where id=r.collection_id for update;
  if not gac_private.payment_request_group_ok(c) then raise exception 'This group is no longer taking numbers. Message GAC.'; end if;
  select array_agg(distinct n order by n) into nums from unnest(coalesce(p_numbers,'{}'::integer[])) n;
  if coalesce(cardinality(nums),0)<>r.pick_count then raise exception 'Choose % numbers',r.pick_count; end if;
  foreach x in array nums loop
    if x<1 or x>c.quantity or not gac_private.payment_request_number_free(c.id,x,r.member_id,r.id) then raise exception 'Number % was just taken. Pick again.',x; end if;
  end loop;
  delete from gac_private.number_holds where collection_id=c.id and edition_number=any(nums);
  insert into public.gac_orders(user_id,collection_id,payment_reference,amount_cents,currency,paid_at,assignment_kind,acknowledgment,acknowledged_at)
  values(r.member_id,c.id,'FREE-PICK-'||r.id::text,0,c.currency,clock_timestamp(),'complimentary',left(ack,5000),case when ack is not null then now() end) returning id into oid;
  insert into public.gac_numbers(collection_id,edition_number,order_id,user_id,callsign_at_purchase)
  select c.id,n,oid,r.member_id,p.callsign from unnest(nums) n;
  update gac_private.payment_requests set status='paid',numbers=nums,acknowledgment=left(ack,5000),acknowledged_at=case when ack is not null then now() end,
    paid_cents=0,paid_at=now(),order_id=oid,hosted_token=null,token_expires_at=null,updated_at=now() where id=r.id;
  return jsonb_build_object('id',r.id,'numbers',nums,'order_id',oid,'already',false);
end $function$;
