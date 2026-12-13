const SUPABASE_URL="https://yuuagwxqhxiiybwjhome.supabase.co";
const KEY="sb_publishable_iYZBPKMeGQlAnst_uXBsRA_V0UL4z8L";
const products=document.getElementById("firearmProducts");
const make=(tag,content)=>{const e=document.createElement(tag);if(content!==undefined)e.textContent=content;return e};
const money=value=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(value/100);
function showError(message){products.replaceChildren(make("p",message));products.firstChild.className="empty"}
let checkoutOpen=false;
function render(items){
  products.replaceChildren();
  if(!items.length){const empty=make("p","No firearms are listed at this time. Check back later or contact GAC.");empty.className="empty";products.append(empty);return}
  for(const item of items){
    const card=make("article");card.className="card";
    const maker=make("div","GASSETT ARMS COMPANY");maker.className="eyebrow";
    const name=make("h2",[item.manufacturer,item.model].filter(Boolean).join(" "));
    if(item.photo_path){const photoButton=make("button");photoButton.type="button";photoButton.className="photo-preview";photoButton.setAttribute("aria-haspopup","dialog");photoButton.setAttribute("aria-label","View larger photo of "+[item.manufacturer,item.model].filter(Boolean).join(" ")+" firearm");const image=make("img");image.src=SUPABASE_URL+"/storage/v1/object/public/gac-product-images/"+item.photo_path.split("/").map(encodeURIComponent).join("/");image.alt=[item.manufacturer,item.model].filter(Boolean).join(" ")+" firearm";image.loading="lazy";image.decoding="async";photoButton.append(image);photoButton.onclick=()=>{const viewer=document.getElementById("firearmPhotoViewer"),large=document.getElementById("firearmPhotoLarge");large.src=image.src;large.alt=image.alt;viewer.showModal();};card.append(photoButton);}
    const meta=make("p",[item.firearm_type,item.caliber,item.condition].filter(Boolean).join(" · "));meta.className="meta";
    const price=make("div",money(item.price_cents));price.className="price";
    const description=make("p",item.public_description||"Contact GAC with questions about this firearm.");
    const label=[item.manufacturer,item.model].filter(Boolean).join(" ");
    const checkout=make("button","Checkout");checkout.type="button";checkout.className="secondary";
    if(checkoutOpen){checkout.onclick=()=>{location.href="firearm-checkout.html?item="+encodeURIComponent(item.id)};checkout.setAttribute("aria-label","Checkout for "+label)}
    else{checkout.disabled=true;checkout.style.cssText="background:#303633;color:#aab3ad;border-color:#4a554d;opacity:.72;cursor:not-allowed";checkout.setAttribute("aria-label","Checkout for "+label+" (coming soon)")}
    card.append(maker,name,meta,price,description,checkout);products.append(card);
  }
}
async function load(){
  try{checkoutOpen=(await (await fetch(SUPABASE_URL+"/functions/v1/gac-firearm-checkout",{method:"POST",headers:{apikey:KEY,"Content-Type":"application/json"},body:JSON.stringify({action:"availability"}),signal:AbortSignal.timeout(8000)})).json()).enabled===true}catch{checkoutOpen=false}
  try{
    const response=await fetch(SUPABASE_URL+"/rest/v1/gac_firearm_catalog?select=id,manufacturer,model,caliber,firearm_type,condition,price_cents,public_description,photo_path&order=manufacturer.asc,model.asc",{
      headers:{apikey:KEY,Accept:"application/json"},cache:"no-store",signal:AbortSignal.timeout(12000)
    });
    if(!response.ok)throw new Error("Catalog is temporarily unavailable.");
    render(await response.json());
  }catch{showError("Firearms could not load. Please refresh or contact GAC.")}
}
const photoViewer=document.getElementById("firearmPhotoViewer");
document.getElementById("closePhotoViewer").onclick=()=>photoViewer.close();
photoViewer.addEventListener("click",event=>{if(event.target===photoViewer)photoViewer.close()});
load();
