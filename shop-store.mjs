// One-page shop: firearms (FastBound catalog, hold-and-review checkout) plus gear and merchandise (cart).
import {stockFor,firstInStockSize,stockLabel} from './merch-inventory.mjs?v=20261026-merch-first-in-stock';
import {CART_KEY,addItem,safeCart} from './merch-cart.mjs?v=20261026-merch-payment-return-reconcile';
import {SUPABASE_URL as BASE,SUPABASE_KEY as KEY} from "./site-env.mjs?v=20261213";
const $=id=>document.getElementById(id);
const make=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
const money=c=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
const STORAGE_URL=BASE+"/storage/v1/object/public/gac-product-images/";
const NFA_WORDS=/suppress|silencer|short.?barrel|sbr|sbs|machine|destructive|any other weapon|\baow\b|nfa/i;
const CHIPS=[["firearms","Firearms"],["optics","Optics"],["accessories","Accessories"],["merch","Merch"]];
const FCART="gac-firearm-cart-v1";
let items=[],checkoutOpen=false,chip="firearms",products=[];

function categoryOfFirearm(f){
  const t=(f.firearm_type||"").toLowerCase();
  if(NFA_WORDS.test(t))return "nfa";
  if(t.includes("pistol")||t.includes("revolver"))return "pistol";
  if(t.includes("shotgun"))return "shotgun";
  if(t.includes("rifle"))return "rifle";
  return "rifle";
}
function norm(){
  const out=[];
  for(const f of firearms)out.push({kind:"firearm",id:f.id,cat:"firearms",type:categoryOfFirearm(f),name:[f.manufacturer,f.model].filter(Boolean).join(" ")||"Firearm",brand:f.manufacturer||"",caliber:f.caliber||"",condition:f.condition||"",meta:[f.firearm_type,f.caliber,f.condition].filter(Boolean).join(" · "),cents:(Number.isInteger(f.sale_price_cents)&&f.sale_price_cents<f.price_cents)?f.sale_price_cents:f.price_cents,regular:f.price_cents,desc:f.public_description||"",photo:f.photo_path?STORAGE_URL+f.photo_path.split("/").map(encodeURIComponent).join("/"):"",raw:f});
  for(const p of products)out.push({kind:"merch",id:p.id,cat:["accessories","optics"].includes(p.category)?p.category:"merch",name:p.name,brand:"",caliber:"",condition:"",meta:(p.sizes?.length>1?"Sizes: "+p.sizes.join(", "):""),cents:p.price_pending?null:p.price_cents,desc:p.description||"",photo:p.images?.[0]||p.image_path||"",raw:p});
  return out;
}
let firearms=[],pendingIds=new Set();
// Checkbox filters: tick any number of options per group. Same group = either one; different groups = all must match.
const TYPE_LABELS={pistol:"Pistol",rifle:"Rifle",shotgun:"Shotgun",nfa:"NFA"};
const PRICE_BUCKETS=[["0-100","Under $100"],["100-500","$100 – $500"],["500-1500","$500 – $1,500"],["1500-","$1,500 and up"]];
const GROUPS=[
 {key:"type",label:"Type",firearmsOnly:true,value:i=>i.type,name:v=>TYPE_LABELS[v]||v,order:Object.keys(TYPE_LABELS)},
 {key:"brand",label:"Brand",value:i=>i.brand},
 {key:"caliber",label:"Caliber",value:i=>i.caliber},
 {key:"condition",label:"Condition",value:i=>i.condition},
 {key:"price",label:"Price",value:i=>PRICE_BUCKETS.find(([r])=>priceOk(i.cents,r))?.[0]||"",name:v=>PRICE_BUCKETS.find(([r])=>r===v)?.[1]||v,order:PRICE_BUCKETS.map(([r])=>r)}
];
const SHOW_FIRST=5;
const sel=Object.fromEntries(GROUPS.map(g=>[g.key,new Set()]));
const expanded=new Set();
function priceOk(cents,range){
  if(!range)return true;if(cents===null)return false;
  const [lo,hi]=range.split("-"),d=cents/100;return d>=Number(lo||0)&&(hi===""||d<Number(hi));
}
function searchOk(i){const q=$("shopSearch").value.trim().toLowerCase();return !q||[i.name,i.brand,i.caliber,i.meta].join(" ").toLowerCase().includes(q)}
function matches(i,skip){return GROUPS.every(g=>g.key===skip||!sel[g.key].size||sel[g.key].has(g.value(i)))}
function visible(){return items.filter(i=>i.cat===chip&&searchOk(i)&&matches(i))}
function selectedCount(){return GROUPS.reduce((n,g)=>n+sel[g.key].size,0)}
function renderFilters(){
  const panel=$("shopFilterPanel"),focusId=document.activeElement?.closest?.("#shopFilterPanel")?document.activeElement.id:"";
  panel.replaceChildren();
  const here=items.filter(i=>i.cat===chip&&searchOk(i));
  for(const g of GROUPS){
    if(g.firearmsOnly&&chip!=="firearms")continue;
    // Count what each option would show, given the other groups' ticks.
    const counts=new Map();
    for(const i of here){const v=g.value(i);if(!v||!matches(i,g.key))continue;counts.set(v,(counts.get(v)||0)+1)}
    for(const v of sel[g.key])if(!counts.has(v))counts.set(v,0);
    let values=[...counts.keys()];
    values.sort(g.order?(a,b)=>g.order.indexOf(a)-g.order.indexOf(b):(a,b)=>a.localeCompare(b));
    if(!values.length)continue;
    const fs=make("fieldset");fs.className="fgroup";fs.append(make("legend",g.label));
    const open=expanded.has(g.key)||values.length<=SHOW_FIRST+1;
    values.forEach((v,idx)=>{
      if(!open&&idx>=SHOW_FIRST&&!sel[g.key].has(v))return;
      const lab=make("label");lab.className="fopt";
      const cb=make("input");cb.type="checkbox";cb.id="f-"+g.key+"-"+v.replace(/[^a-z0-9]/gi,"_");cb.checked=sel[g.key].has(v);
      cb.onchange=()=>{cb.checked?sel[g.key].add(v):sel[g.key].delete(v);applyFilters()};
      const n=make("span",(g.name?g.name(v):v)+" ");const c=make("span","("+counts.get(v)+")");c.className="fcount";n.append(c);
      lab.append(cb,n);fs.append(lab);
    });
    if(values.length>SHOW_FIRST+1){const m=make("button",open?"See less":"See more ("+(values.length-SHOW_FIRST)+")");m.type="button";m.className="fmore";m.id="fmore-"+g.key;m.onclick=()=>{open?expanded.delete(g.key):expanded.add(g.key);renderFilters()};fs.append(m)}
    panel.append(fs);
  }
  if(!panel.children.length){const e=make("p","No filters for this section.");e.className="meta";panel.append(e)}
  const actions=make("div");actions.className="factions";
  const clear=make("button","Clear filters");clear.type="button";clear.className="link-btn";clear.id="shopClear";clear.onclick=()=>{clearFilters();applyFilters()};
  const n=visible().length,show=make("button","Show results ("+n+")");show.type="button";show.className="fshow";show.id="fshow";show.onclick=()=>setFilterPanel(false);
  actions.append(clear,show);panel.append(actions);
  if(focusId)document.getElementById(focusId)?.focus();
}
function applyFilters(){updateFilterLabel();render();renderFilters()}function readCart(){try{return safeCart(JSON.parse(localStorage.getItem(CART_KEY)||"[]"),products)}catch{return []}}
function readFirearmCart(){try{const ids=JSON.parse(localStorage.getItem(FCART)||"[]");return Array.isArray(ids)?ids.filter(id=>typeof id==="string"):[]}catch{return []}}
function saveFirearmCart(ids){try{localStorage.setItem(FCART,JSON.stringify(ids))}catch{}}
// This browser's own unfinished checkout for a firearm (set by firearm-checkout.mjs).
function myOpenCheckout(id){try{const invoice=localStorage.getItem("gac-firearm-open-"+id),access=invoice&&localStorage.getItem("gac-firearm-order-"+invoice);return invoice&&access?{invoice,access}:null}catch{return null}}
function forgetOpenCheckout(id){try{localStorage.removeItem("gac-firearm-open-"+id)}catch{}}
const checkoutCall=body=>get("/functions/v1/gac-firearm-checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
// "Pending sale" is for other shoppers. If the only thing pending is this buyer's own unfinished card entry
// (e.g. their card was declined), they can retry right away.
async function releaseOwnPending(){
  for(const id of [...pendingIds]){
    const mine=myOpenCheckout(id);if(!mine)continue;
    try{const o=await checkoutCall({action:"status",invoice:mine.invoice,access:mine.access});
      if(o?.status==="pending_authorization")pendingIds.delete(id);
      else if(!["authorized_pending_review","capture_processing","void_processing"].includes(o?.status))forgetOpenCheckout(id);
    }catch{forgetOpenCheckout(id)}
  }
}
// Removing a firearm from the cart ends this buyer's unfinished checkout so it is back to "Add to cart" for everyone.
async function cancelOwnCheckout(id){
  const mine=myOpenCheckout(id);if(!mine)return;
  try{await checkoutCall({action:"cancel",invoice:mine.invoice,access:mine.access})}catch{}
  forgetOpenCheckout(id);
}
function firearmsInCart(){const ids=readFirearmCart();return ids.map(id=>items.find(i=>i.kind==="firearm"&&i.id===id)).filter(Boolean)}
function updateBadge(){const n=readCart().reduce((a,x)=>a+x.quantity,0)+firearmsInCart().length,b=$("firearmsCartCount");if(b){b.textContent=String(n);b.hidden=n<1}}
function cartLine(name,meta,cents){
  const row=make("div");row.className="cart-line";
  const left=make("div");left.className="cart-name";left.append(make("strong",name));if(meta){const m=make("span",meta);m.className="meta";left.append(m)}
  const price=make("span",money(cents));price.className="cart-price";
  const actions=make("div");actions.className="cart-actions";
  row.append(left,price,actions);return {row,actions};
}
function renderCart(){
  const body=$("shopCartBody");body.replaceChildren();
  const fl=firearmsInCart(),ml=readCart();
  if(!fl.length&&!ml.length){const e=make("p","Your cart is empty.");e.className="meta";body.append(e);return}
  if(fl.length){
    const g=make("section");g.className="cart-group";g.append(make("h3","Ships to your dealer"));
    const m=make("p","Check out one firearm at a time. Your card is held, not charged, until GAC approves your order and your dealer.");m.className="meta";g.append(m);
    for(const i of fl){
      const {row,actions}=cartLine(i.name,i.meta,i.cents);
      const rm=make("button","Remove");rm.type="button";rm.className="link-btn";rm.onclick=async()=>{rm.disabled=true;saveFirearmCart(readFirearmCart().filter(x=>x!==i.id));updateBadge();await cancelOwnCheckout(i.id);await refreshPending();renderCart();render()};
      if(pendingIds.has(i.id)){const pn=make("span","Pending sale");pn.className="meta";actions.append(rm,pn);g.append(row);continue}
      const go=make("a","Checkout");go.className="cart-go";go.href="firearm-checkout.html?item="+encodeURIComponent(i.id);
      actions.append(rm,go);g.append(row);
    }
    body.append(g);
  }
  if(ml.length){
    const g=make("section");g.className="cart-group";g.append(make("h3","Ships to you"));
    const m=make("p","Charged at checkout and shipped to your address.");m.className="meta";g.append(m);
    let total=0;
    for(const line of ml){
      const p=products.find(x=>x.id===line.id);if(!p)continue;total+=p.price_cents*line.quantity;
      const {row,actions}=cartLine(p.name,[(p.sizes?.length>1?"Size "+line.size:""),"Qty "+line.quantity].filter(Boolean).join(" · "),p.price_cents*line.quantity);
      const rm=make("button","Remove");rm.type="button";rm.className="link-btn";rm.onclick=()=>{try{localStorage.setItem(CART_KEY,JSON.stringify(readCart().filter(x=>!(x.id===line.id&&x.size===line.size))))}catch{}updateBadge();renderCart()};
      actions.append(rm);g.append(row);
    }
    const foot=make("div");foot.className="cart-foot";const sub=make("span","Subtotal "+money(total));sub.className="cart-sub";
    const go=make("a","Checkout");go.className="cart-go";go.href="index.html?cart=merch";foot.append(sub,go);g.append(foot);
    body.append(g);
  }
}
function card(i){
  const c=make("article");c.className="card";
  const tag=make("span",i.kind==="firearm"?"Ships to your dealer":"Ships to you");tag.className="tag";c.append(tag);
  // The photo and name open the item's own page with more photos and specs.
  const detail=(i.kind==="firearm"?"firearm.html?id=":"product.html?id=")+encodeURIComponent(i.id);
  if(i.photo){const img=make("img");img.className="photo-fill";img.src=i.photo;img.alt=i.name;img.loading="lazy";img.onerror=()=>{img.hidden=true};
    if(detail){const a=make("a");a.href=detail;a.className="card-link";a.setAttribute("aria-label","View details for "+i.name);a.append(img);c.append(a)}else c.append(img)}
  if(detail){const h=make("h2");const a=make("a",i.name);a.href=detail;a.className="card-title-link";h.append(a);c.append(h)}else c.append(make("h2",i.name));
  if(i.meta){const m=make("p",i.meta);m.className="meta";c.append(m)}
  const pr=make("div",i.cents===null?"Price coming soon":money(i.cents));pr.className="price";
  if(i.kind==="firearm"&&i.regular&&i.cents<i.regular){const was=make("s",money(i.regular));was.className="price-was";pr.append(" ",was);const tag=make("span","On sale");tag.className="sale-tag";c.append(tag)}
  c.append(pr);
  if(i.desc){
    // Quick view: the description shows 3 lines, with See more / See less when it runs longer.
    const d=make("p",i.desc);d.className="card-desc";
    const t=make("button","See more");t.type="button";t.className="link-btn desc-toggle";t.setAttribute("aria-expanded","false");t.hidden=true;
    t.onclick=()=>{const open=d.classList.toggle("open");t.textContent=open?"See less":"See more";t.setAttribute("aria-expanded",String(open))};
    c.append(d,t);
    requestAnimationFrame(()=>{if(d.scrollHeight>d.clientHeight+2)t.hidden=false});
  }
  if(detail){const more=make("a","View details");more.href=detail;more.className="link-btn card-more";c.append(more)}
  if(i.kind==="firearm"){
    const b=make("button","Add to cart");b.type="button";b.setAttribute("aria-label","Add "+i.name+" to cart");
    const st=make("p","");st.className="add-status";st.setAttribute("role","status");
    if(pendingIds.has(i.id)){b.disabled=true;b.textContent="Pending sale";b.style.cssText="background:#2c2a1f;color:#d9c488;border:1px solid #7d6a3c;cursor:not-allowed"}
    else if(checkoutOpen){
      b.onclick=()=>{
        const ids=readFirearmCart();
        if(ids.includes(i.id)){st.textContent="Already in your cart. ";}
        else{ids.push(i.id);saveFirearmCart(ids);updateBadge();st.textContent="Added. ";}
        const a=make("button","View cart");a.type="button";a.className="link-btn";a.style.minHeight="0";a.onclick=openCart;st.append(a);
      };
    }else{b.disabled=true;b.textContent="Coming soon";b.style.cssText="background:#303633;color:#aab3ad;opacity:.72;cursor:not-allowed"}
    c.append(b,st);
  }else{
    const p=i.raw,sizes=p.sizes||[];let sel=null;
    if(sizes.length>1){sel=make("select");sel.className="size";sel.setAttribute("aria-label","Size for "+p.name);for(const s of sizes){const o=new Option(s+(stockFor(p,s)===0?" (out of stock)":""),s);sel.append(o)}const f=firstInStockSize(p);if(f)sel.value=f;c.append(sel)}
    const status=make("p","");status.className="add-status";status.setAttribute("role","status");
    const b=make("button","Add to cart");b.type="button";
    if(p.price_pending){b.disabled=true;b.textContent="Coming soon"}
    else{
      // Sold-out options cannot be added; the button follows the chosen size.
      const sync=()=>{const out=stockFor(p,sel?sel.value:sizes[0])===0;b.disabled=out;b.textContent=out?"Out of stock":"Add to cart";b.style.cssText=out?"background:#303633;color:#aab3ad;opacity:.72;cursor:not-allowed":"";if(out)status.textContent="This option is out of stock."};
      sync();if(sel)sel.addEventListener("change",()=>{status.textContent="";sync()});
    }
    b.onclick=()=>{
      try{
        const size=sel?sel.value:sizes[0];
        const next=addItem(readCart(),p,size,1);
        localStorage.setItem(CART_KEY,JSON.stringify(next));updateBadge();
        status.textContent="Added. ";const a=make("button","View cart");a.type="button";a.className="link-btn";a.style.minHeight="0";a.onclick=openCart;status.append(a);
      }catch(e){status.textContent=e.message}
    };
    c.append(b,status);
  }
  return c;
}
function render(){
  const list=visible(),g=$("shopGrid");g.replaceChildren();
  $("shopCount").textContent=list.length+(list.length===1?" item":" items");
  if(!list.length){const e=make("p",items.length?"Nothing matches those filters.":"Nothing is listed right now. Check back soon or contact GAC.");e.className="empty";g.append(e);return}
  for(const i of list)g.append(card(i));
  $("shopNote").hidden=!list.some(i=>i.kind==="firearm");
}
function buildChips(){
  const host=$("shopChips");host.replaceChildren();
  for(const [key,label] of CHIPS){
    if(!items.some(i=>i.cat===key))continue;
    const b=make("button",label);b.type="button";b.setAttribute("aria-pressed",String(chip===key));
    b.onclick=()=>{chip=key;for(const x of host.children)x.setAttribute("aria-pressed",String(x===b));clearFilters();refreshFilters();render()};host.append(b);
  }
}
async function get(path,opts={}){const r=await fetch(BASE+path,{headers:{apikey:KEY,Accept:"application/json",...(opts.headers||{})},method:opts.method||"GET",body:opts.body,cache:"no-store",signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}
async function refreshPending(){
  try{const v=await get("/rest/v1/rpc/gac_firearm_pending_ids",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});pendingIds=new Set(Array.isArray(v)?v:[])}catch{}
  await releaseOwnPending();
}
async function load(){
  const [avail,fire,pend,merch]=await Promise.allSettled([
    get("/functions/v1/gac-firearm-checkout",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"availability"})}),
    get("/rest/v1/gac_firearm_catalog?select=id,manufacturer,model,caliber,firearm_type,condition,price_cents,sale_price_cents,public_description,photo_path&order=manufacturer.asc,model.asc"),
    get("/rest/v1/rpc/gac_firearm_pending_ids",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}),
    get("/rest/v1/gac_merch_products?select=id,name,description,price_cents,shipping_cents,sizes,image_path,images,published,category,price_pending,stock:gac_merch_stock(size,quantity)&published=eq.true&order=sort_order,created_at")
  ]);
  checkoutOpen=avail.status==="fulfilled"&&avail.value?.enabled===true;
  pendingIds=new Set(pend.status==="fulfilled"&&Array.isArray(pend.value)?pend.value:[]);
  await releaseOwnPending();
  firearms=fire.status==="fulfilled"&&Array.isArray(fire.value)?fire.value:[];
  products=merch.status==="fulfilled"&&Array.isArray(merch.value)?merch.value:[];
  if(fire.status==="rejected"&&merch.status==="rejected"){const g=$("shopGrid");g.replaceChildren(make("p","The shop could not load. Please refresh or contact GAC."));g.firstChild.className="empty";return}
  items=norm();
  if(!items.some(i=>i.cat===chip)){const first=CHIPS.find(([k])=>items.some(i=>i.cat===k));if(first)chip=first[0]}
  buildChips();refreshFilters();render();updateBadge();
  if(new URLSearchParams(location.search).get("cart")==="1")openCart();
}
function clearFilters(){for(const g of GROUPS)sel[g.key].clear()}
function refreshFilters(){renderFilters();updateFilterLabel()}
function updateFilterLabel(){const n=selectedCount();const t=$("shopFilterToggle");t.textContent=n?"Filter ("+n+")":"Filter";t.dataset.active=String(n>0)}
function setFilterPanel(open){if(open)renderFilters();$("shopFilterPanel").hidden=!open;$("shopFilterToggle").setAttribute("aria-expanded",String(open))}
$("shopFilterToggle").onclick=()=>setFilterPanel($("shopFilterPanel").hidden);
const form=$("shopFilters");form.onsubmit=e=>e.preventDefault();$("shopSearch").addEventListener("input",()=>{render();if(!$("shopFilterPanel").hidden)renderFilters()});
function openCart(){renderCart();const d=$("shopCart");if(!d.open)d.showModal()}
$("shopCartClose").onclick=()=>$("shopCart").close();
$("shopCart").addEventListener("click",e=>{if(e.target===$("shopCart"))$("shopCart").close()});
const cartLink=$("firearmsCartLink");if(cartLink)cartLink.addEventListener("click",e=>{e.preventDefault();openCart()});
const viewer=$("firearmPhotoViewer");if(viewer){const x=$("closePhotoViewer");if(x)x.onclick=()=>viewer.close()}
addEventListener("storage",updateBadge);
load();
