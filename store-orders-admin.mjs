import {trackingLink} from './tracking-link.mjs?v=1';
import {formatOrderReference} from './order-reference.mjs?v=20261028-ak-reference';
const money=cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const text=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e};
const STATUS_LABELS={pending_fulfillment:"Paid · awaiting fulfillment",processing:"Processing",shipped:"Shipped",delivered:"Delivered",cancelled:"Cancelled"};
const CARRIERS=["","USPS","UPS","FedEx","DHL","Other"];
const field=(parent,labelText,control)=>{const wrap=document.createElement("label");wrap.textContent=labelText;wrap.append(control);parent.append(wrap);return control};

export function mountStoreOrdersAdmin({client,addAdmin,action,status,onNewOrders=()=>{}}){
 const panel=addAdmin("storeOrders","Orders & shipping",'<div class="card so-head"><div class="top"><div><h2>Orders & shipping</h2><p class="meta">Everything customers have bought, in one place.</p></div><button id="storeOrdersRefresh" type="button" class="secondary">Refresh</button></div><div class="so-usps"><button id="soUspsSync" type="button" class="secondary">Check USPS tracking now</button><input id="soUspsNum" type="text" placeholder="Test a USPS tracking number" aria-label="USPS tracking number to test" maxlength="40"><button id="soUspsTest" type="button" class="secondary">Test</button></div><p id="soUspsOut" class="meta" role="status"></p><div id="storeOrdersStatus" role="status" aria-live="polite"></div></div><div class="card" id="soMerch"><div class="so-filters" id="soFilters"></div><input id="soSearch" type="search" placeholder="Search order number, email or name" aria-label="Search orders"><div id="storeOrdersList"></div></div><div class="card" id="soReviews"><h3>Payment reviews</h3><p class="meta">Stock stays reserved on these. Verify the payment in Authorize.Net and contact the customer before resolving.</p><div id="merchCheckoutReviews"></div></div><style>.so-usps{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px}.so-usps input{flex:1 1 200px;min-width:0}.so-filters{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}.so-filters button{padding:7px 12px;border-radius:999px;border:1px solid #405140;background:transparent;color:inherit;cursor:pointer}.so-filters button[aria-pressed=true]{background:#332a18;border-color:#d4b466}.so-order{border:1px solid #405140;border-radius:10px;padding:14px;margin:12px 0;display:grid;gap:10px}.so-order header{display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;align-items:baseline}.so-chip{padding:2px 10px;border-radius:999px;border:1px solid #405140;font-size:.85em}.so-chip.todo{border-color:#d4b466;color:#d4b466}.so-order .so-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.so-order p{margin:0}</style>');
 const $=id=>panel.querySelector("#"+id);
 let owner=false,orders=[],reviewOrders=[],epoch=0,filter="todo",term="";
 const bucket=o=>["pending_fulfillment","processing"].includes(o.fulfillment_status)?"todo":o.fulfillment_status==="shipped"?"shipped":"done";
 async function load(){
  if(!owner)return;const version=epoch;
  $("storeOrdersStatus").textContent="Loading orders…";
  const [ordersResult,reviewsResult]=await Promise.all([client.from("gac_store_orders").select("*").order("created_at",{ascending:false}),client.rpc("gac_owner_merch_orders")]);
  if(ordersResult.error)throw ordersResult.error;if(reviewsResult.error)throw reviewsResult.error;if(!owner||version!==epoch)return;
  orders=ordersResult.data||[];reviewOrders=(reviewsResult.data||[]).filter(order=>["review","refund_pending","partially_refunded"].includes(order.state));onNewOrders(orders.filter(order=>order.fulfillment_status==="pending_fulfillment").length+reviewOrders.length);render();$("storeOrdersStatus").textContent="";
 }
 const linesOf=list=>(Array.isArray(list)?list:[]).map(item=>[item.name,item.size&&"Size "+item.size,item.quantity&&"Qty "+item.quantity].filter(Boolean).join(" · ")).join(" | ");
 function render(){
  const counts={todo:0,shipped:0,done:0};for(const o of orders)counts[bucket(o)]++;
  const bar=$("soFilters");bar.replaceChildren();
  for(const [k,label] of [["todo","To ship"],["shipped","Shipped"],["done","Finished"],["all","All"]]){const b=text("button",label+" ("+(k==="all"?orders.length:counts[k])+")");b.type="button";b.setAttribute("aria-pressed",String(filter===k));b.onclick=()=>{filter=k;render();};bar.append(b);}
  const reviewHost=$("merchCheckoutReviews");reviewHost.replaceChildren();
  if(!reviewOrders.length)reviewHost.append(text("p","No merchandise payment reviews need attention."));
  for(const order of reviewOrders){const card=document.createElement("div");card.className="so-order";const head=document.createElement("header");head.append(text("strong",order.invoice+" · "+money(order.total_cents)),text("span",(order.state||"review").replaceAll("_"," "),"so-chip todo"));card.append(head,text("p","Created "+new Date(order.created_at).toLocaleString()+" · "+linesOf(order.lines)));if(order.email)card.append(text("p","Customer: "+order.email));if(order.note)card.append(text("p","GAC note: "+order.note));reviewHost.append(card)}
  const host=$("storeOrdersList");host.replaceChildren();
  if(!orders.length){host.append(text("p","No merchandise orders yet."));return;}
  const q=term.trim().toLowerCase();
  const shown=orders.filter(o=>(filter==="all"||bucket(o)===filter)&&(!q||[formatOrderReference(o),o.customer_email,(o.shipping_address||{}).name,o.tracking_number].filter(Boolean).join(" ").toLowerCase().includes(q)));
  if(!shown.length){host.append(text("p",q?"No orders match that search.":"Nothing here right now."));return;}
  for(const order of shown){
   const card=document.createElement("div");card.className="so-order";
   const head=document.createElement("header");head.append(text("strong","Order "+formatOrderReference(order)+" · "+money(order.total_cents)),text("span",STATUS_LABELS[order.fulfillment_status]||order.fulfillment_status,"so-chip"+(bucket(order)==="todo"?" todo":"")));
   card.append(head,text("p",new Date(order.created_at).toLocaleString()+" · "+(order.customer_email||"")),text("p",linesOf(order.items)||"No items recorded."));
   const address=order.shipping_address||{},addressText=[address.name,address.address1,address.address2,[address.city,address.state,address.postal_code].filter(Boolean).join(", "),address.country].filter(Boolean).join(" · ");
   card.append(text("p","Ship to: "+(addressText||"No shipping address recorded.")));
   const statusSelect=document.createElement("select");
   for(const [value,label] of Object.entries(STATUS_LABELS)){const o=text("option",label);o.value=value;statusSelect.append(o);}
   statusSelect.value=order.fulfillment_status;
   const carrier=document.createElement("select");
   for(const value of CARRIERS){const o=text("option",value||"Select carrier");o.value=value;carrier.append(o);}
   carrier.value=order.carrier||"";
   const tracking=document.createElement("input");tracking.type="text";tracking.maxLength=120;tracking.value=order.tracking_number||"";tracking.placeholder="Tracking number";
   const trackingUrl=document.createElement("input");trackingUrl.type="url";trackingUrl.maxLength=1000;trackingUrl.value=order.tracking_url||"";trackingUrl.placeholder="Left blank = built from the tracking number";
   const fields=document.createElement("div");fields.className="so-fields";
   field(fields,"Status",statusSelect);field(fields,"Carrier",carrier);field(fields,"Tracking number",tracking);field(fields,"Tracking link",trackingUrl);
   const save=text("button","Save");save.type="button";save.className="secondary";save.style.justifySelf="start";
   save.onclick=()=>action(async()=>{
    const url=trackingUrl.value.trim()||trackingLink(carrier.value,tracking.value);
    if(url&&!/^https:\/\//i.test(url))throw Error("Tracking link must start with https://");
    const nextStatus=statusSelect.value,now=new Date().toISOString(),userResult=await client.auth.getUser();
    const patch={fulfillment_status:nextStatus,carrier:carrier.value||null,tracking_number:tracking.value.trim()||null,tracking_url:url||null,shipped_at:nextStatus==="shipped"||nextStatus==="delivered"?(order.shipped_at||now):null,delivered_at:nextStatus==="delivered"?(order.delivered_at||now):null,updated_at:now,updated_by:userResult.data?.user?.id||null};
    const {error}=await client.from("gac_store_orders").update(patch).eq("id",order.id);
    if(error)throw error;
    await load();status("Order "+formatOrderReference(order)+" updated.");
   });
   card.append(fields,save);host.append(card);
  }
 }
 const usps=async body=>{const {data,error}=await client.functions.invoke("gac-usps-tracking",{body});if(error){let m="";try{m=(await error.context.json()).error||""}catch(_){}throw Error(m||"USPS check failed")}if(data?.error)throw Error(data.error);return data};
 $("soUspsTest").onclick=()=>action(async()=>{const out=$("soUspsOut");out.textContent="Asking USPS…";try{const d=await usps({action:"test",tracking:$("soUspsNum").value});const r=d.result||{};out.textContent=r.ok?"USPS says: "+(r.category||"(no category)")+(r.summary?" · "+r.summary:""):"USPS could not look that up (HTTP "+r.http+")"+(r.message?": "+r.message:"")}catch(e){out.textContent=e.message}});
 $("soUspsSync").onclick=()=>action(async()=>{const out=$("soUspsOut");out.textContent="Checking USPS…";try{const d=await usps({action:"sync"});out.textContent="Checked "+d.checked+" shipped order"+(d.checked===1?"":"s")+" · "+d.delivered+" delivered"+(d.failed?" · "+d.failed+" could not be checked":"");await load()}catch(e){out.textContent=e.message}});
 $("soSearch").oninput=e=>{term=e.target.value;render();};
 $("storeOrdersRefresh").onclick=()=>action(load);
 async function refreshIndicator(){if(!owner)return;const version=epoch,[ordersResult,reviewsResult]=await Promise.all([client.from("gac_store_orders").select("fulfillment_status"),client.rpc("gac_owner_merch_orders")]);if(ordersResult.error)throw ordersResult.error;if(reviewsResult.error)throw reviewsResult.error;if(!owner||version!==epoch)return;onNewOrders((ordersResult.data||[]).filter(order=>order.fulfillment_status==="pending_fulfillment").length+(reviewsResult.data||[]).filter(order=>["review","refund_pending","partially_refunded"].includes(order.state)).length);}
 return {sync(isOwner){const next=!!isOwner;if(owner!==next){owner=next;epoch++;}return owner?load():Promise.resolve();},refreshIndicator,clear(){owner=false;epoch++;onNewOrders(0);orders=[];reviewOrders=[];$("storeOrdersList").replaceChildren();$("merchCheckoutReviews").replaceChildren();$("soFilters").replaceChildren();$("storeOrdersStatus").textContent="";}};
}
