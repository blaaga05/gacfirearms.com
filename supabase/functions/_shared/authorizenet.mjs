export const API='https://api.authorize.net/xml/v1/request.api';
const PRODUCTION_PROJECT='https://yuuagwxqhxiiybwjhome.supabase.co';
export function gatewayConfig(env){
 const mode=env('AUTHORIZENET_ENVIRONMENT')||'production';
 if(!['sandbox','production'].includes(mode))throw Error('Invalid payment environment');
 const sandbox=mode==='sandbox';
 // Sandbox payments must never create orders in the production member database.
 if(sandbox&&(!env('AUTHORIZENET_SANDBOX_PROJECT_URL')||env('SUPABASE_URL')!==env('AUTHORIZENET_SANDBOX_PROJECT_URL')||env('SUPABASE_URL')===PRODUCTION_PROJECT))throw Error('Sandbox requires an isolated Supabase project');
 const prefix=sandbox?'AUTHORIZENET_SANDBOX_':'AUTHORIZENET_';
 const origin=env('GAC_SITE_ORIGIN')||'https://gacfirearms.com';
 if(!/^https:\/\/[^/?#]+$/.test(origin))throw Error('Invalid site origin');
 if(sandbox&&origin==='https://gacfirearms.com')throw Error('Sandbox requires an isolated site origin');
 return {mode,origin,api:sandbox?'https://apitest.authorize.net/xml/v1/request.api':API,
 payment:sandbox?'https://test.authorize.net/payment/payment':'https://accept.authorize.net/payment/payment',
 webhooks:sandbox?'https://apitest.authorize.net/rest/v1/webhooks':'https://api.authorize.net/rest/v1/webhooks',
 login:env(prefix+'API_LOGIN_ID')?.trim(),key:env(prefix+'TRANSACTION_KEY')?.trim(),signature:env(prefix+'SIGNATURE_KEY')?.trim()};
}

export function backend(env,fetcher=fetch){
 const url=env('SUPABASE_URL'),key=env('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}').default;
 return async(name,args)=>{if(!url||!key)throw Error('Backend not configured');const r=await fetcher(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Payment database operation failed');const text=await r.text();return text?JSON.parse(text):null};
}
export async function authorize(env,name,params,fetcher=fetch,allowEmpty=false){
 const {login,key,api}=gatewayConfig(env);if(!login||!key)throw Error('Payment gateway not configured');
 const r=await fetcher(api,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({[name]:{merchantAuthentication:{name:login,transactionKey:key},...params}}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Payment gateway unavailable');const data=JSON.parse((await r.text()).replace(/^\uFEFF/,''));if(data.messages?.resultCode!=='Ok'&&!(allowEmpty&&data.messages?.message?.some(m=>m.code==='E00040'))){const code=data.messages?.message?.[0]?.code;throw Object.assign(Error('Payment gateway could not complete this request'),{code:/^E[0-9]{5}$/.test(code||'')?code:undefined,detail:String(data.messages?.message?.[0]?.text||'').slice(0,300)});}return data;
}
export function cents(value){const s=String(value);if(!/^\d{1,8}(\.\d{1,2})?$/.test(s))throw Error('Invalid gateway amount');const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0'));}
export async function processNotification(env,data,fetcher=fetch){
 const db=backend(env,fetcher),tx=String(data.payload?.id||'');
 if(!/^\d{1,30}$/.test(tx))throw Error('Invalid transaction');
 // Reporting failures leave the durable notification pending and request retry.
 let response;
 try{response=await authorize(env,'getTransactionDetailsRequest',{transId:tx},fetcher)}catch(e){throw e}
 const t=response.transaction;
 if(!t||String(t.transId)!==tx)throw Error('Transaction details unavailable');
 // Firearm holds (invoice GAF...) use their own hold/capture flow, separate from logo and merchandise payments.
 if(/^GAF/.test(String(t.order?.invoiceNumber||''))){
  const {observeFirearmTransaction}=await import('../gac-firearm-checkout/handler.mjs');
  const seen=await observeFirearmTransaction(env,t,fetcher);
  const firearmOutcome=seen.outcome==='authorized'?'credited':seen.outcome==='ignored'?'ignored':'review';
  await db('gac_finish_authorizenet_notification',{p_notification:data.notificationId,p_outcome:firearmOutcome});
  return firearmOutcome;
 }
 // Owner payment requests (invoice GAP...) mark only their own request paid.
 if(/^GAP/.test(String(t.order?.invoiceNumber||''))){
  const {observePaymentRequest}=await import('../gac-payment-request/handler.mjs');
  const seen=await observePaymentRequest(env,t,fetcher);
  await db('gac_finish_authorizenet_notification',{p_notification:data.notificationId,p_outcome:seen.outcome});
  return seen.outcome;
 }
 const {observeTransaction}=await import('../gac-payment-recovery/handler.mjs');
 const result=await observeTransaction(env,t,fetcher);
 const outcome=result.outcome==='credited'?'credited':['review','replacement'].includes(result.outcome)?'review':'ignored';
 // A recognized GAC capture can arrive before its order row is visible, or
 // before Authorize.Net's transaction details have settled. Keep it retryable
 // instead of permanently completing the notification as ignored.
 const invoice=String(t.order?.invoiceNumber||'');
 if(outcome==='ignored'&&/^(?:GAM|GAC)[a-f\d]{17}$/i.test(invoice)&&!result.terminal)throw Error('Recognized GAC payment is not ready to reconcile; retry required');
 await db('gac_finish_authorizenet_notification',{p_notification:data.notificationId,p_outcome:outcome});
 return outcome;
}

export async function liveWebhookReady(env,fetcher=fetch){
 const {login,key,webhooks}=gatewayConfig(env);if(!login||!key)return false;
 const r=await fetcher(webhooks,{headers:{Authorization:'Basic '+btoa(login+':'+key),'Accept':'application/json'},signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Webhook configuration could not be checked');const rows=await r.json();const expected=env('SUPABASE_URL')+'/functions/v1/gac-authorizenet-webhook';
 return Array.isArray(rows)&&rows.some(x=>x.url===expected&&x.status==='active'&&x.eventTypes?.includes('net.authorize.payment.authcapture.created'));
}
