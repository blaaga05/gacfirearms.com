-- Payment requests: give the member a fresh Authorize.net page each time they tap Pay.
-- Authorize.net hosted-page tokens expire 15 minutes after they are created. The old
-- session reused a cached token for up to 14 minutes, so a member who reopened the
-- page could land on a session with only a few minutes left and time out.
-- Now a cached token is reused only if it was created in the last 2 minutes
-- (double-tap protection); otherwise the edge function mints a new one.
-- Payment safety is unchanged: only a signed webhook with the exact amount marks a request paid.
create or replace function public.gac_payment_request_session(p_id uuid, p_member uuid, p_token text default null::text, p_numbers integer[] default null::integer[], p_acknowledgment text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r gac_private.payment_requests; c public.gac_collections; nums integer[]; x integer;
begin
  select * into r from gac_private.payment_requests where id=p_id and member_id=p_member for update;
  if not found then raise exception 'Payment request not found'; end if;
  if r.status<>'open' then raise exception 'This payment request is no longer open'; end if;
  if r.number_mode<>'none' and p_token is null then
    select * into strict c from public.gac_collections where id=r.collection_id for update;
    if not gac_private.payment_request_group_ok(c) then raise exception 'This group is no longer taking numbers'; end if;
    if char_length(coalesce(p_acknowledgment,''))<20 then raise exception 'Acknowledgment required'; end if;
    if r.number_mode='member' then
      select array_agg(distinct n order by n) into nums from unnest(coalesce(p_numbers,'{}'::integer[])) n;
      if coalesce(cardinality(nums),0)<>r.pick_count then raise exception 'Choose % numbers',r.pick_count; end if;
      if r.token_expires_at>now() and r.numbers is distinct from nums then raise exception 'Finish or wait out the open payment page before changing numbers'; end if;
    else nums:=r.numbers; end if;
    foreach x in array nums loop
      if x<1 or x>c.quantity or not gac_private.payment_request_number_free(c.id,x,r.member_id,r.id) then raise exception 'Number % was just taken. Pick again.',x; end if;
    end loop;
    if r.number_mode='member' then
      delete from gac_private.number_holds where collection_id=c.id and edition_number=any(nums) and (user_id=r.member_id or expires_at<=clock_timestamp());
      insert into gac_private.number_holds(collection_id,edition_number,user_id,expires_at)
      select c.id,n,r.member_id,clock_timestamp()+interval '16 minutes' from unnest(nums) n;
    end if;
    update gac_private.payment_requests set numbers=nums,acknowledgment=left(p_acknowledgment,5000),acknowledged_at=now(),updated_at=now() where id=p_id returning * into r;
  end if;
  if p_token is not null then
    update gac_private.payment_requests set hosted_token=p_token,token_expires_at=now()+interval '14 minutes',updated_at=now() where id=p_id returning * into r;
  end if;
  return jsonb_build_object('id',r.id,'invoice',r.invoice,'amount_cents',r.amount_cents,'description',r.description,'numbers',r.numbers,
    'token',case when r.token_expires_at>now()+interval '12 minutes' then r.hosted_token end,'expires_at',r.token_expires_at);
end $function$;
