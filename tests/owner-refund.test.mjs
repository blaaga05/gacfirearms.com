import test from 'node:test';
import assert from 'node:assert/strict';
import {createOwnerRefundHandler,sendRefund} from '../supabase/functions/gac-owner-refund/handler.mjs';

const ORDER='11111111-2222-3333-4444-555555555555',OWNER='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',REQ='99999999-2222-3333-4444-555555555555';
const env=n=>({SUPABASE_URL:'https://p.supabase.co',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',AUTHORIZENET_API_LOGIN_ID:'l',AUTHORIZENET_TRANSACTION_KEY:'k'})[n];
function fake({status='settledSuccessfully',owner=true,gateway='1',begin={id:REQ,transaction_id:'500',amount_cents:2000,full_refund:false,unit_cents:2000}}={}){
 const calls=[],rpc=[];
 const fetcher=async(url,init={})=>{const body=init.body?JSON.parse(init.body):null;calls.push({url,body});
  if(url.endsWith('/auth/v1/user'))return new Response(JSON.stringify({id:OWNER}));
  if(url.endsWith('/rpc/gac_is_owner'))return new Response(JSON.stringify(owner));
  if(url.includes('/rest/v1/rpc/')){const name=url.split('/rpc/')[1];rpc.push({name,body});
   if(name==='gac_refund_request_begin')return new Response(JSON.stringify(begin));
   if(name==='gac_observe_gateway_transaction')return new Response(JSON.stringify('observed'));
   return new Response(JSON.stringify(name==='gac_refund_request_release'?{released:1}:null));}
  if(url.includes('request.api')){
   if(body.getTransactionDetailsRequest){const id=body.getTransactionDetailsRequest.transId;return new Response(JSON.stringify({messages:{resultCode:'Ok'},transaction:id==='500'?{transId:'500',transactionType:'authCaptureTransaction',transactionStatus:status,settleAmount:'40.00',order:{invoiceNumber:'GAC6e7ec502e4784db6b'},payment:{creditCard:{cardNumber:'XXXX1111'}},responseCode:1}:{transId:id,transactionType:'refundTransaction',transactionStatus:'refundPendingSettlement',settleAmount:'20.00',refTransId:'500',responseCode:1}}));}
   if(body.createTransactionRequest)return new Response(JSON.stringify({messages:{resultCode:'Ok'},transactionResponse:{responseCode:gateway,transId:gateway==='1'?'777':'0',errors:gateway==='1'?undefined:[{errorText:'Card declined refund'}]}}));
  }
  throw Error('unexpected '+url);};
 return {calls,rpc,fetcher};
}
const req=(body,auth='Bearer jwt')=>new Request('https://x/functions/v1/gac-owner-refund',{method:'POST',headers:auth?{authorization:auth}:{},body:JSON.stringify(body)});
const gw=f=>f.calls.filter(c=>c.body?.createTransactionRequest).map(c=>c.body.createTransactionRequest.transactionRequest);

test('settled charge: partial refund of exact amount with last 4, then numbers released',async()=>{
 const f=fake(),res=await createOwnerRefundHandler({env,fetcher:f.fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2]}));
 const b=await res.json();assert.equal(res.status,200);assert.equal(b.state,'released');
 const [t]=gw(f);assert.equal(t.transactionType,'refundTransaction');assert.equal(t.amount,'20.00');assert.equal(t.payment.creditCard.cardNumber,'1111');assert.equal(t.refTransId,'500');
 assert.deepEqual(f.rpc.find(r=>r.name==='gac_refund_request_begin').body,{p_order:ORDER,p_numbers:[2],p_actor:OWNER});
 assert.ok(f.rpc.some(r=>r.name==='gac_refund_request_release'));
});
test('unsettled + whole order: voids instead of refunding',async()=>{
 const f=fake({status:'capturedPendingSettlement',begin:{id:REQ,transaction_id:'500',amount_cents:4000,full_refund:true}});
 const b=await (await createOwnerRefundHandler({env,fetcher:f.fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2,8]}))).json();
 assert.equal(b.state,'released');const [t]=gw(f);assert.equal(t.transactionType,'voidTransaction');assert.equal(t.amount,undefined);
});
test('unsettled + partial: queued, nothing sent to Authorize.net',async()=>{
 const f=fake({status:'capturedPendingSettlement'});
 const b=await (await createOwnerRefundHandler({env,fetcher:f.fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2]}))).json();
 assert.equal(b.state,'waiting_settlement');assert.equal(gw(f).length,0);
 assert.equal(f.rpc.find(r=>r.name==='gac_refund_request_update').body.p_status,'waiting_settlement');
});
test('declined refund is marked failed and nothing is released',async()=>{
 const f=fake({gateway:'3'}),res=await createOwnerRefundHandler({env,fetcher:f.fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2]}));
 assert.equal(res.status,502);assert.match((await res.json()).error,/Card declined refund/);
 assert.equal(f.rpc.filter(r=>r.name==='gac_refund_request_update').at(-1).body.p_status,'failed');assert.ok(!f.rpc.some(r=>r.name==='gac_refund_request_release'));
});
test('owner only, and the queue needs the internal token',async()=>{
 assert.equal((await createOwnerRefundHandler({env,fetcher:fake({owner:false}).fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2]}))).status,403);
 assert.equal((await createOwnerRefundHandler({env,fetcher:fake().fetcher,logger:null})(req({action:'refund',order:ORDER,numbers:[2]},null))).status,401);
 const f=fake();f.fetcher.verify=false;
 assert.equal((await createOwnerRefundHandler({env,fetcher:fake().fetcher,logger:null})(req({action:'process_queue'},null))).status,401);
});
test('money moved but release step failed: still reports success and stays queued for release',async()=>{
 const f=fake();const base=f.fetcher;const fetcher=async(u,i)=>{if(u.endsWith('/rpc/gac_refund_request_release'))return new Response('fail',{status:500});return base(u,i)};
 const out=await sendRefund(env,{id:REQ,transaction_id:'500',amount_cents:2000,full_refund:false,numbers:[2]},fetcher);
 assert.equal(out.state,'sent');assert.match(out.message,/Refunded \$20\.00/);
});
