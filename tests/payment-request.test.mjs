import test from 'node:test';
import assert from 'node:assert/strict';
import {createPaymentRequestHandler,observePaymentRequest,paymentRequestSettings} from '../supabase/functions/gac-payment-request/handler.mjs';

const ID='11111111-2222-3333-4444-555555555555',USER='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const env=n=>({SUPABASE_URL:'https://yuuagwxqhxiiybwjhome.supabase.co',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service',AUTHORIZENET_API_LOGIN_ID:'login',AUTHORIZENET_TRANSACTION_KEY:'key'})[n];
function fake({session={id:ID,invoice:'GAPABCDEF0123456789A',amount_cents:4500,description:'Custom logo',token:null},webhook=true,userOk=true}={}){
 const calls=[];
 const fetcher=async(url,init={})=>{calls.push({url,body:init.body});
  if(url.endsWith('/auth/v1/user'))return new Response(JSON.stringify({id:USER}),{status:userOk?200:401});
  if(url.includes('/rest/v1/webhooks'))return new Response(JSON.stringify(webhook?[{url:'https://yuuagwxqhxiiybwjhome.supabase.co/functions/v1/gac-authorizenet-webhook',status:'active',eventTypes:['net.authorize.payment.authcapture.created']}]:[]));
  if(url.endsWith('/rpc/gac_payment_request_session'))return new Response(JSON.stringify({...session,expires_at:'2026-12-15T22:00:00Z'}));
  if(url.endsWith('/rpc/gac_observe_payment_request'))return new Response(JSON.stringify({outcome:'credited'}));
  if(url.includes('request.api'))return new Response(JSON.stringify({token:'hosted-token-123',messages:{resultCode:'Ok'}}));
  throw Error('unexpected '+url);};
 return {calls,fetcher};
}
const req=(body,auth='Bearer jwt')=>new Request('https://x/functions/v1/gac-payment-request',{method:'POST',headers:auth?{authorization:auth}:{},body:JSON.stringify(body)});

test('member gets a hosted token for exactly the server amount',async()=>{
 const f=fake(),res=await createPaymentRequestHandler({env,fetcher:f.fetcher,logger:null})(req({action:'pay',id:ID,amount:1}));
 assert.equal(res.status,200);const body=await res.json();assert.equal(body.token,'hosted-token-123');
 const gw=JSON.parse(f.calls.find(c=>c.url.includes('request.api')).body).getHostedPaymentPageRequest;
 assert.equal(gw.transactionRequest.amount,'45.00');assert.equal(gw.transactionRequest.order.invoiceNumber,'GAPABCDEF0123456789A');
 const lookup=JSON.parse(f.calls.find(c=>c.url.endsWith('gac_payment_request_session')).body);assert.equal(lookup.p_member,USER);
});
test('existing unexpired token is reused, no new gateway call',async()=>{
 const f=fake({session:{id:ID,invoice:'GAPABCDEF0123456789A',amount_cents:4500,description:'x',token:'saved-token-abc'}});
 const res=await createPaymentRequestHandler({env,fetcher:f.fetcher,logger:null})(req({action:'pay',id:ID}));
 assert.equal((await res.json()).token,'saved-token-abc');assert.ok(!f.calls.some(c=>c.url.includes('request.api')));
});
test('sign-in required and bad ids rejected',async()=>{
 const h=createPaymentRequestHandler({env,fetcher:fake().fetcher,logger:null});
 assert.equal((await h(req({action:'pay',id:ID},null))).status,401);
 assert.equal((await h(req({action:'pay',id:'nope'}))).status,400);
 assert.equal((await createPaymentRequestHandler({env,fetcher:fake({userOk:false}).fetcher,logger:null})(req({action:'pay',id:ID}))).status,401);
});
test('no payment page when webhook is not active',async()=>{
 const res=await createPaymentRequestHandler({env,fetcher:fake({webhook:false}).fetcher,logger:null})(req({action:'pay',id:ID}));
 assert.equal(res.status,409);
});
test('webhook observer only handles GAP invoices and sends gateway amount',async()=>{
 const f=fake();
 assert.deepEqual(await observePaymentRequest(env,{transId:'9',order:{invoiceNumber:'GAMabc'}},f.fetcher),{outcome:'ignored'});
 const r=await observePaymentRequest(env,{transId:'99',transactionType:'authCaptureTransaction',responseCode:1,settleAmount:45,order:{invoiceNumber:'GAPABCDEF0123456789A'}},f.fetcher);
 assert.equal(r.outcome,'credited');const sent=JSON.parse(f.calls.at(-1).body);assert.equal(sent.p_amount_cents,4500);assert.equal(sent.p_response_code,'1');
});
test('hosted page returns to account and never saves cards',()=>{
 const s=Object.fromEntries(paymentRequestSettings('https://gacfirearms.com').setting.map(x=>[x.settingName,JSON.parse(x.settingValue)]));
 assert.equal(s.hostedPaymentReturnOptions.url,'https://gacfirearms.com/account.html');assert.equal(s.hostedPaymentCustomerOptions.addPaymentProfile,false);
});
