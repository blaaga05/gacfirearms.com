// Owner: Checkout controls > Order & receipt emails. One switch for every customer email about physical orders and sales receipts.
export function mountOrderEmailSwitch({client,after,action,status}){
 const card=document.createElement('div');card.className='card';card.id='orderEmailCard';
 card.innerHTML='<h2>Order &amp; receipt emails</h2><p id="oeState" role="status"></p><p class="meta">Covers order confirmations, shipping and delivery updates, firearm order updates, and receipts you email from Sales receipts. Digital logo purchases never send these.</p><button id="oeToggle" type="button" role="switch" disabled>…</button>';
 after.after(card);
 const state=card.querySelector('#oeState'),toggle=card.querySelector('#oeToggle');let current=null;
 function paint(){const on=current?.enabled===true;
  state.textContent=!current?'Could not load. Tap to try again.':on?(current.live_mode?'ENABLED':'ENABLED · Test mode: every email goes to '+(current.test_recipient||'the owner')):'DISABLED';
  toggle.disabled=false;toggle.setAttribute('aria-checked',String(on));toggle.textContent=!current?'Try again':on?'Enabled · Click to disable':'Disabled · Click to enable';
  toggle.style.cssText='background:'+(on?'#245c3b':'#732e32')+';color:#fff;border:1px solid '+(on?'#65b582':'#d28b8e')+';border-radius:6px;padding:6px 9px;min-height:34px;width:100%;max-width:100%;white-space:normal';
 }
 async function call(args){const {data,error}=await client.rpc('gac_owner_order_emails',args);if(error)throw error;current=data;paint();}
 const load=()=>call({}).catch(()=>{current=null;paint();});
 toggle.onclick=()=>action(async()=>{if(!current)return load();const next=!current.enabled;
  if(!next&&!confirm('Turn off customer order and receipt emails? Emails still waiting to go out will be dropped.'))return;
  toggle.disabled=true;try{await call({p_enabled:next});status(next?'Order and receipt emails are on.':'Order and receipt emails are off.');}finally{toggle.disabled=false;}});
 // Load when the page is first shown (owner only), not at sign-in.
 const seen=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){seen.disconnect();load();}});seen.observe(card);
 return{refresh:load};
}
