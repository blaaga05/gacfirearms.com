// One-page shop: firearms (FastBound catalog, hold-and-review checkout) plus gear and merchandise (cart).
import {stockFor,firstInStockSize,stockLabel} from './merch-inventory.mjs?v=20261026-merch-first-in-stock';
import {CART_KEY,addItem,safeCart} from './merch-cart.mjs?v=20261026-merch-payment-return-reconcile';
const BASE="https://yuuagwxqhxiiybwjhome.supabase.co";
const KEY="sb_publishable_iYZBPKMeGQlAnst_uXBsRA_V0UL4z8L";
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
  if(t.includes("rifle")||t.includes("shotgun"))return "rifle";
  return "rifle";
}
function norm(){
  const out=[];
  for(const f of firearms)out.push({kind:"firearm",id:f.id,cat:"firearms",type:categoryOfFirearm(f),name:[f.manufacturer,f.model].filter(Boolean).join(" ")||"Firearm",brand:f.manufacturer||"",caliber:f.caliber||"",condition:f.condition||"",meta:[f.firearm_type,f.caliber,f.condition].filter(Boolean).join(" · "),cents:f.price_cents,desc:f.public_description||"",photo:f.photo_path?STORAGE_URL+f.photo_path.split("/").map(encodeURIComponent).join("/"):"",raw:f});
  for(const p of products)out.push({kind:"merch",id:p.id,cat:["accessories","optics"].includes(p.category)?p.category:"merch",name:p.name,brand:"",caliber:"",condition:"",meta:(p.sizes?.length>1?"Sizes: "+p.sizes.join(", "):""),cents:p.price_pending?null:p.price_cents,desc:p.description||"",photo:p.image_path||"",raw:p});
  return out;
}
let firearms=[],pendingIds=new Set();
function fillSelect(id,values){const s=$(id),first=s.options[0];s.replaceChildren(first);for(const v of [...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b)))s.append(new Option(v,v))}
function priceOk(cents,range){
  if(!range)return true;if(cents===null)return false;
  const [lo,hi]=range.split("-"),d=cents/100;return d>=Number(lo||0)&&(hi===""||d<Number(hi));
}
function visible(){
  const q=$("shopSearch").value.trim().toLowerCase(),brand=$("shopBrand").value,cal=$("shopCaliber").value,cond=$("shopCondition").value,price=$("shopPrice").value;
  const type=$("shopType").value;
  return items.filter(i=>i.cat===chip&&(!type||i.type===type)&&(!brand||i.brand===brand)&&(!cal||i.caliber===cal)&&(!cond||i.condition===cond)&&priceOk(i.cents,price)&&(!q||[i.name,i.brand,i.caliber,i.meta].join(" ").toLowerCase().includes(q)));
}
function readCart(){try{return safeCart(JSON.parse(localStorage.getItem(CART_KEY)||"[]"),products)}catch{return []}}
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
  if(i.photo){const img=make("img");img.className="photo-fill";img.src=i.photo;img.alt=i.name;img.loading="lazy";img.onerror=()=>{img.hidden=true};c.append(img)}
  c.append(make("h2",i.name));
  if(i.meta){const m=make("p",i.meta);m.className="meta";c.append(m)}
  const pr=make("div",i.cents===null?"Price coming soon":money(i.cents));pr.className="price";c.append(pr);
  if(i.desc)c.append(make("p",i.desc));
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
    get("/rest/v1/gac_firearm_catalog?select=id,manufacturer,model,caliber,firearm_type,condition,price_cents,public_description,photo_path&order=manufacturer.asc,model.asc"),
    get("/rest/v1/rpc/gac_firearm_pending_ids",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}),
    get("/rest/v1/gac_merch_products?select=id,name,description,price_cents,shipping_cents,sizes,image_path,published,category,price_pending,stock:gac_merch_stock(size,quantity)&published=eq.true&order=sort_order,created_at")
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
function clearFilters(){for(const id of ["shopType","shopBrand","shopCaliber","shopCondition","shopPrice"])$(id).value=""}
function refreshFilters(){
  const here=items.filter(i=>i.cat===chip);
  fillSelect("shopBrand",here.map(i=>i.brand));fillSelect("shopCaliber",here.map(i=>i.caliber));fillSelect("shopCondition",here.map(i=>i.condition));
  for(const [wrap,id] of [["wrapBrand","shopBrand"],["wrapCaliber","shopCaliber"],["wrapCondition","shopCondition"]])$(wrap).hidden=$(id).options.length<2;
  $("wrapType").hidden=chip!=="firearms";
  updateFilterLabel();
}
function updateFilterLabel(){const n=["shopType","shopBrand","shopCaliber","shopCondition","shopPrice"].filter(id=>$(id).value).length;const t=$("shopFilterToggle");t.textContent=n?"Filter ("+n+")":"Filter";t.dataset.active=String(n>0)}
function setFilterPanel(open){$("shopFilterPanel").hidden=!open;$("shopFilterToggle").setAttribute("aria-expanded",String(open))}
$("shopFilterToggle").onclick=()=>setFilterPanel($("shopFilterPanel").hidden);
// Picking a filter option closes the panel so the results are right there; the button shows the count, e.g. "Filter (1)".
$("shopFilterPanel").addEventListener("change",e=>{if(e.target.tagName==="SELECT")setFilterPanel(false)});
$("shopClear").onclick=()=>{clearFilters();updateFilterLabel();render();setFilterPanel(false)};
const form=$("shopFilters");form.onsubmit=e=>e.preventDefault();form.addEventListener("input",()=>{updateFilterLabel();render()});form.addEventListener("change",()=>{updateFilterLabel();render()});
function openCart(){renderCart();const d=$("shopCart");if(!d.open)d.showModal()}
$("shopCartClose").onclick=()=>$("shopCart").close();
$("shopCart").addEventListener("click",e=>{if(e.target===$("shopCart"))$("shopCart").close()});
const cartLink=$("firearmsCartLink");if(cartLink)cartLink.addEventListener("click",e=>{e.preventDefault();openCart()});
const viewer=$("firearmPhotoViewer");if(viewer){const x=$("closePhotoViewer");if(x)x.onclick=()=>viewer.close()}
addEventListener("storage",updateBadge);
load();
