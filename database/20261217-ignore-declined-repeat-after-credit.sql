-- Payment sync: once a checkout is credited by one successful payment, a declined/voided/expired
-- repeat attempt on the same checkout is ignored instead of flipping the paid allocation back to
-- manual review (which made "Clear resolved decline" keep reappearing after every gateway sync).
-- Applied to live (GAC Website) and sandbox (GAC Payment Sandbox) on 2026-12-17.
do $mig$
declare d text; old text:='elsif a.checkout_id is not null and a.transaction_id<>p_transaction then reason:=''Another payment is already associated with this checkout'';';
new text:='elsif a.checkout_id is not null and a.transaction_id<>p_transaction and s in(''voided'',''declined'',''expired'',''failedReview'') and i.order_id is not null and i.status=''credited'' then update gac_private.authorizenet_checkouts set payment_checked_at=clock_timestamp() where id=i.id; return ''ignored''; '||old;
begin
 select pg_get_functiondef('public.gac_apply_authorizenet_payment(text,text,integer,timestamp with time zone,text,text)'::regprocedure) into d;
 if position(old in d)=0 then raise exception 'expected text not found'; end if;
 if position('return ''ignored''; elsif a.checkout_id is not null and a.transaction_id<>p_transaction then' in d)>0 then return; end if;
 execute replace(d,old,new);
end $mig$;
