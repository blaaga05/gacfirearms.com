const $=(root,id)=>root.querySelector("#"+id)||document.getElementById(id);
const money=cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;return node};
import {previewSkus} from "./gac-sku.mjs?v=20261213-preview2";

export function mountFirearmAdmin({client,addAdmin,action,status,onNewOrders=()=>{}}){
  const panel=addAdmin("firearms","Firearm inventory",'<div class="card"><h2>Firearm order requests</h2><p>Requests are not paid orders or inventory reservations. Review the transfer details and contact the customer directly.</p><button id="firearmOrdersRefresh" type="button" class="secondary">Refresh requests</button><div id="firearmOrders"></div></div><div class="card"><h2>Serialized firearms</h2><p>Sync items from FastBound, set a public price and description, and choose which available items appear in the separate Firearms store. Serial numbers stay in this owner panel.</p><button id="firearmSync" type="button">Sync FastBound inventory</button><p id="firearmSyncStatus" role="status"></p><label for="firearmPick">Inventory item</label><select id="firearmPick"></select><form id="firearmEdit"><label for="firearmPrice">Website price ($)</label><input id="firearmPrice" type="number" min="0.01" max="1000000" step="0.01" required><label for="firearmDescription">Public description</label><textarea id="firearmDescription" maxlength="3000"></textarea><label for="firearmSalePrice">Sale price ($, optional)</label><input id="firearmSalePrice" type="number" min="0.01" max="1000000" step="0.01" placeholder="Leave blank for no sale"><p class="small">When set and lower than the website price, the shop shows the regular price crossed out and checkout charges the sale price.</p><label for="firearmPhoto">Listing photos (up to 8 · saved as WebP · the first photo is the main one)</label><input id="firearmPhoto" type="file" accept="image/jpeg,image/png,image/webp" multiple><p id="firearmPhotoStatus" role="status"></p><div id="firearmPhotos" style="display:flex;flex-wrap:wrap;gap:10px;margin:8px 0 14px"></div><h3>Specifications</h3><p class="small">Fill in what applies; blank fields are hidden on the gun\'s page.</p><div id="firearmSpecs" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:0 12px"></div><label for="firearmRestricted">Extra restricted states for this gun</label><input id="firearmRestricted" type="text" maxlength="300" placeholder="e.g. CA, NY, NJ" autocomplete="off"><p class="small">Two-letter state codes separated by commas, only for states beyond the store-wide do-not-ship list (that list always applies).</p><label class="check"><input id="firearmPublished" type="checkbox"><span>Publish on the Firearms page</span></label><button id="firearmSave">Save listing</button><p id="firearmEditStatus" role="status"></p></form></div><div class="card"><h2>Firearm shipping, tax &amp; blocked states</h2><label for="firearmShippingCents">Flat shipping charge per firearm order ($)</label><input id="firearmShippingCents" type="number" min="0" max="10000" step="0.01" value="0"><p class="meta">Charged when the firearm ships to the buyer\'s dealer. Local pickup has no shipping charge.</p><h3>Sales tax (automatic)</h3><p class="meta">Checkout works out the tax for you: out-of-state dealer = no tax; Georgia dealer = that dealer\'s county rate; local pickup = Houston County rate.</p><label class="check"><input id="firearmTaxShipping" type="checkbox"><span>Charge Georgia sales tax on shipping</span></label><h3>Do not ship to (all firearms)</h3><label for="firearmBlockedStates">States blocked for every listing</label><textarea id="firearmBlockedStates" rows="2" maxlength="300" placeholder="e.g. CA, NY, NJ" autocomplete="off" style="width:100%;box-sizing:border-box;resize:vertical"></textarea><p class="meta">Two-letter codes separated by commas. Checkout refuses buyers who live in, or dealers located in, these states, and every listing shows them as can\'t-ship states. A listing\'s own restricted states are added on top.</p><button id="firearmPricingSave" type="button">Save shipping settings</button><p id="firearmPricingStatus" role="status"></p></div>');
  let owner=false,epoch=0,items=[],orders=[],photos=[];
  // GAC SKU preview (read-only): shows the SKU each synced firearm would get. Nothing is written to FastBound.
  const skuCard=document.createElement("div");skuCard.className="card sku-preview";
  skuCard.innerHTML='<h2>GAC SKU preview</h2><p>Suggested GAC SKUs for in-stock firearms. Format: GAC-[type][N new / U used]-[maker]-[year]-[number]. Firearms that already have a GAC SKU keep it. On the live site, each Sync saves GAC SKUs to FastBound (up to 5 per sync); an old code is moved to the MPN field when that field is empty. Final numbers are assigned at sync, so they can differ from this preview.</p><div class="sku-preview-list" id="skuPreviewList"></div>';
  panel.append(skuCard);
  {const st=document.createElement("style");st.textContent=".sku-preview-list{display:grid;gap:10px}.sku-row{display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:center;padding:12px 14px;border:1px solid #33433a;border-radius:10px;background:#0c120e}.sku-row .sku-gun{font-weight:700;color:#eef2ec;overflow-wrap:anywhere}.sku-row .sku-meta{grid-column:1/-1;font-size:12px;color:#8fa496}.sku-row code{font:700 14px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;padding:5px 8px;border-radius:6px;background:#1b251f;border:1px solid #3d5245;color:#dfe9e1;white-space:nowrap}.sku-row code.sku-new{border-color:#8a7440;color:#f3dfa6;background:#221c0e}.sku-row .sku-note{grid-column:1/-1;font-size:12px;color:#d9b56a}@media(max-width:560px){.sku-row{grid-template-columns:1fr}}";document.head.append(st);}
  function renderSkuPreview(){
    const host=$(skuCard,"skuPreviewList");host.replaceChildren();
    const rows=previewSkus(items.filter(x=>x.is_available));
    if(!rows.length){host.append(text("p","No in-stock firearms synced from FastBound yet."));return;}
    for(const r of rows){
      const row=document.createElement("div");row.className="sku-row";
      const code=text("code",r.suggested||r.current);if(r.suggested)code.className="sku-new";
      row.append(text("span",[r.item.manufacturer,r.item.model].filter(Boolean).join(" ")),code);row.firstChild.className="sku-gun";
      row.append(text("span","Item "+(r.item.item_number||"—")+" · "+(r.item.firearm_type||"Type blank")+" · "+(r.item.condition||"Condition blank")+" · "+(r.suggested?(r.replaces?"Will replace "+r.replaces+" on next sync":"Saved on next sync"):r.reason)));row.lastChild.className="sku-meta";
      if(r.suggested&&r.reason){const n=text("span","Check: "+r.reason);n.className="sku-note";row.append(n);}
      host.append(row);
    }
  }
  const SPEC_FIELDS=[["capacity","Capacity","e.g. 13 + 1"],["action","Action","e.g. Striker fired"],["finish","Finish","e.g. Black"],["sights","Sights","e.g. Fixed white dot"],["weight","Weight","e.g. 19 oz"],["magazines","Magazines included","e.g. 2"]];
  const STATES=new Set("AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "));
  const publicUrl=path=>client.storage.from("gac-product-images").getPublicUrl(path).data.publicUrl;
  const read=async actionName=>{const {data,error}=await client.functions.invoke("gac-firearms-admin",{body:{action:actionName}});if(error)throw error;if(data?.error)throw Error(data.error);return data;};
  const pricing=async body=>{const {data,error}=await client.functions.invoke("gac-firearm-pricing-settings",{body});if(error)throw error;if(data?.error)throw Error(data.error);return data;};
  async function loadPricing(){
    const version=epoch;$(panel,"firearmPricingStatus").textContent="Loading saved settings…";
    const saved=await pricing({action:"get"});if(!owner||version!==epoch)return;
    $(panel,"firearmShippingCents").value=((saved.shipping_cents||0)/100).toFixed(2);
    $(panel,"firearmTaxShipping").checked=(saved.tax_rates||[]).some(r=>r.state==="GA"&&r.taxShipping===true);
    $(panel,"firearmBlockedStates").value=(saved.blocked_states||[]).join(", ");
    $(panel,"firearmPricingStatus").textContent="";
  }
  async function savePricing(){
    if(!owner)throw Error("Owner access required.");
    const raw=$(panel,"firearmShippingCents").value,shippingCents=Math.round(Number(raw)*100);
    if(!Number.isSafeInteger(shippingCents)||shippingCents<0||shippingCents>1000000)throw Error("Enter a flat shipping amount from $0 to $10,000.");
    // Tax rates are automatic; the only stored choice is whether Georgia tax also applies to shipping.
    const taxShipping=$(panel,"firearmTaxShipping").checked;
    const taxRates=taxShipping?[{state:"GA",jurisdiction:"All Georgia",rateBps:0,taxShipping:true}]:[];
    const blockedStates=[...new Set($(panel,"firearmBlockedStates").value.toUpperCase().split(/[^A-Z]+/).filter(Boolean))].sort();
    const badBlocked=blockedStates.filter(x=>!STATES.has(x));if(badBlocked.length)throw Error("Not a state code: "+badBlocked.join(", ")+". Use two-letter codes like CA, NY.");
    $(panel,"firearmPricingStatus").textContent="Saving…";
    const saved=await pricing({action:"save",shippingCents,taxRates,blockedStates});
    $(panel,"firearmBlockedStates").value=(saved.blocked_states||blockedStates).join(", ");
    const shipTxt=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format((saved.shipping_cents??shippingCents)/100);
    $(panel,"firearmPricingStatus").textContent="Saved. Firearm shipping: "+shipTxt+". Georgia tax on shipping: "+((saved.tax_rates||[]).some(r=>r.state==="GA"&&r.taxShipping)?"on":"off")+". Do-not-ship states: "+((saved.blocked_states||blockedStates).length||"none")+".";
    status("Firearm shipping settings saved.");
  }
  {const host=$(panel,"firearmSpecs");for(const [key,label,ph] of SPEC_FIELDS){const l=text("label",label);l.htmlFor="firearmSpec_"+key;const i=document.createElement("input");i.id="firearmSpec_"+key;i.type="text";i.maxLength=80;i.placeholder=ph;i.autocomplete="off";const w=document.createElement("div");w.append(l,i);host.append(w);}}
  function selected(){return items.find(x=>x.fastbound_item_id===$(panel,"firearmPick").value);}
  async function preparePhoto(file){
    if(!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("Choose a JPG, PNG, or WebP photo.");
    if(file.size>30*1024*1024)throw Error("Choose a photo smaller than 30 MB.");
    if(typeof createImageBitmap!=="function"){if(file.type==="image/webp"&&file.size<=5*1024*1024)return {blob:file,type:file.type};throw Error("This browser cannot convert photos. Upload a WebP under 5 MB.");}
    let bitmap;
    try{bitmap=await createImageBitmap(file)}catch{throw Error("This photo could not be opened. Save it as JPG, PNG, or WebP and try again.");}
    try{
      // Every listing photo is saved as WebP, at most 1600px, to keep storage small.
      const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const context=canvas.getContext("2d");if(!context)throw Error("The photo could not be prepared. Try a smaller image.");
      context.drawImage(bitmap,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/webp",0.82));
      if(!blob||blob.type!=="image/webp")throw Error("This browser could not save the photo as WebP. Try Chrome, or upload a WebP.");
      if(blob.size>5*1024*1024)throw Error("This photo is still over 5 MB after resizing. Try a smaller image.");
      return {blob,type:blob.type};
    }finally{bitmap.close?.();}
  }
  function renderPhotos(){
    const host=$(panel,"firearmPhotos");host.replaceChildren();
    photos.forEach((ph,idx)=>{
      const box=document.createElement("div");box.style.cssText="width:120px;border:1px solid #303a33;padding:6px;border-radius:6px;background:#0b100d";
      const img=document.createElement("img");img.src=ph.url;img.alt="Listing photo "+(idx+1);img.style.cssText="display:block;width:100%;height:90px;object-fit:contain;background:#fff";
      const cap=text("p",idx===0?"Main photo":"Photo "+(idx+1));cap.className="small";cap.style.margin="4px 0";
      const row=document.createElement("div");row.style.cssText="display:flex;gap:4px;flex-wrap:wrap";
      if(idx>0){const main=document.createElement("button");main.type="button";main.className="secondary";main.textContent="Make main";main.style.cssText="padding:4px 6px;font-size:12px;min-height:0";main.onclick=()=>{photos.unshift(photos.splice(idx,1)[0]);renderPhotos();};row.append(main);}
      const rm=document.createElement("button");rm.type="button";rm.className="secondary";rm.textContent="Remove";rm.style.cssText="padding:4px 6px;font-size:12px;min-height:0";rm.onclick=()=>{if(ph.url.startsWith("blob:"))URL.revokeObjectURL(ph.url);photos.splice(idx,1);renderPhotos();};row.append(rm);
      box.append(img,cap,row);host.append(box);
    });
  }
  function clearPhotos(){for(const ph of photos)if(ph.url.startsWith("blob:"))URL.revokeObjectURL(ph.url);photos=[];}
  function edit(item){
    clearPhotos();$(panel,"firearmPhoto").value="";$(panel,"firearmPhotoStatus").textContent="";
    for(const [key] of SPEC_FIELDS)$(panel,"firearmSpec_"+key).value=item?.specs?.[key]||"";
    $(panel,"firearmSalePrice").value=item?.sale_price_cents?(item.sale_price_cents/100).toFixed(2):"";
    $(panel,"firearmRestricted").value=(item?.restricted_states||[]).join(", ");
    if(!item){$(panel,"firearmPrice").value="";$(panel,"firearmDescription").value="";$(panel,"firearmPublished").checked=false;$(panel,"firearmPublished").disabled=true;renderPhotos();$(panel,"firearmEditStatus").textContent="No synced item selected.";return;}
    $(panel,"firearmPrice").value=item.price_cents?(item.price_cents/100).toFixed(2):"";
    $(panel,"firearmDescription").value=item.public_description||"";
    $(panel,"firearmPublished").checked=!!item.published;$(panel,"firearmPublished").disabled=!item.is_available;
    const paths=(item.photo_paths&&item.photo_paths.length)?item.photo_paths:(item.photo_path?[item.photo_path]:[]);
    photos=paths.map(path=>({path,url:publicUrl(path)}));renderPhotos();
    $(panel,"firearmEditStatus").textContent=item.manufacturer+" "+item.model+" · Serial "+item.serial_number+" · "+(item.is_available?"Available in FastBound":"Not currently available");
  }
  async function loadItems(){
    const version=epoch,data=await read("list");if(!owner||version!==epoch)return;
    items=data.items||[];const pick=$(panel,"firearmPick");const old=pick.value;pick.replaceChildren();
    for(const item of items){const option=document.createElement("option");option.value=item.fastbound_item_id;option.textContent=[item.manufacturer,item.model,item.serial_number,item.is_available?"Available":"Unavailable"].filter(Boolean).join(" · ");pick.append(option);}
    pick.value=items.some(x=>x.fastbound_item_id===old)?old:(items[0]?.fastbound_item_id||"");edit(selected());renderSkuPreview();
  }
  async function loadOrders(){
    const version=epoch,data=await read("orders");if(!owner||version!==epoch)return;
    orders=data.orders||[];onNewOrders(orders.filter(order=>order.review_status==="pending_review").length);const host=$(panel,"firearmOrders");host.replaceChildren();
    if(!orders.length){host.append(text("p","No firearm requests yet."));return;}
    for(const order of orders){
      const row=document.createElement("details");row.className="firearm-request";
      const summary=text("summary",order.firearm_name+" · "+order.buyer_name+" · "+order.review_status.replaceAll("_"," "));
      const details=document.createElement("div");
      const ffl=order.transfer_method==="destination_ffl"?order.destination_ffl_name+" · "+order.destination_ffl_city+", "+order.destination_ffl_state+" · "+(order.destination_ffl_phone||order.destination_ffl_email):"Pickup request at GAC";
      details.append(text("p","Price shown: "+money(order.price_cents)+" · Residence: "+order.residence_state),text("p","Buyer: "+order.buyer_name+" · "+order.buyer_email+" · "+(order.buyer_phone||"No phone provided")),text("p","Transfer request: "+ffl),text("p",new Date(order.created_at).toLocaleString()));
      const select=document.createElement("select");for(const [value,label] of [["pending_review","Pending review"],["contacted","Contacted"],["declined","Declined"]]){const option=text("option",label);option.value=value;select.append(option);}select.value=order.review_status;
      const save=document.createElement("button");save.type="button";save.className="secondary";save.textContent="Update review status";
      save.onclick=()=>action(async()=>{const {data,error}=await client.functions.invoke("gac-firearms-admin",{body:{action:"review-request",requestId:order.id,status:select.value}});if(error)throw error;if(data?.error)throw Error(data.error);await loadOrders();status("Request status updated.");});
      details.append(select,save);row.append(summary,details);host.append(row);
    }
  }
  $(panel,"firearmEdit").addEventListener("invalid",event=>{if(event.target.id==="firearmPrice")$(panel,"firearmEditStatus").textContent="Enter the website price before saving the listing.";},true);
  $(panel,"firearmPick").onchange=()=>edit(selected());
  $(panel,"firearmPhoto").onchange=()=>{
    const files=[...($(panel,"firearmPhoto").files||[])];$(panel,"firearmPhoto").value="";
    const room=8-photos.length;if(files.length>room)$(panel,"firearmPhotoStatus").textContent="Only "+Math.max(0,room)+" more photo(s) fit (8 max).";else $(panel,"firearmPhotoStatus").textContent=files.length?"Photo(s) added · save the listing to upload them.":"";
    for(const file of files.slice(0,Math.max(0,room)))photos.push({file,url:URL.createObjectURL(file)});renderPhotos();
  };
  $(panel,"firearmSync").onclick=()=>action(async()=>{if(!owner)throw Error("Owner access required.");$(panel,"firearmSyncStatus").textContent="Syncing FastBound inventory…";const result=await client.functions.invoke("gac-firearms-admin",{body:{action:"sync"}});if(result.error)throw result.error;if(result.data?.error)throw Error(result.data.error);await loadItems();const sk=result.data.skus||{};let skuText="";if(sk.enabled){if(sk.assigned?.length)skuText+=" · GAC SKUs saved to FastBound: "+sk.assigned.map(a=>a.item+" → "+a.sku+(a.replaced?" (was "+a.replaced+(a.mpn?", "+a.mpn:"")+")":"")).join("; ")+".";if(sk.problems?.length)skuText+=" · SKU problem: "+sk.problems.join(" ");else if(sk.remaining)skuText+=" · "+sk.remaining+" more firearm(s) will get SKUs on the next sync.";}$(panel,"firearmSyncStatus").textContent="Sync complete · "+result.data.imported+" serialized items checked at "+new Date(result.data.syncedAt).toLocaleString()+"."+skuText+" Review each item before publishing.";status(sk.problems?.length?"Synced, but a SKU needs attention.":"FastBound inventory synced.");});
  $(panel,"firearmEdit").onsubmit=e=>{e.preventDefault();action(async()=>{
    if(!owner)throw Error("Owner access required.");const item=selected();if(!item)throw Error("Sync inventory and select an item first.");
    const priceCents=Math.round(Number($(panel,"firearmPrice").value)*100);if(!Number.isSafeInteger(priceCents)||priceCents<1)throw Error("Enter a valid website price.");
    const saleRaw=$(panel,"firearmSalePrice").value.trim();let salePriceCents=null;
    if(saleRaw){salePriceCents=Math.round(Number(saleRaw)*100);if(!Number.isSafeInteger(salePriceCents)||salePriceCents<1)throw Error("Enter a valid sale price, or leave it blank.");if(salePriceCents>=priceCents)throw Error("The sale price must be lower than the website price.");}
    const restrictedStates=[...new Set($(panel,"firearmRestricted").value.toUpperCase().split(/[^A-Z]+/).filter(Boolean))];
    const bad=restrictedStates.filter(x=>!STATES.has(x));if(bad.length)throw Error("Not a state code: "+bad.join(", ")+". Use two-letter codes like CA, NY.");
    const specs={};for(const [key] of SPEC_FIELDS){const v=$(panel,"firearmSpec_"+key).value.trim();if(v)specs[key]=v;}
    const paths=[];
    for(let n=0;n<photos.length;n++){const ph=photos[n];
      if(ph.path){paths.push(ph.path);continue;}
      $(panel,"firearmPhotoStatus").textContent="Preparing photo "+(n+1)+" of "+photos.length+"…";
      try{const prepared=await preparePhoto(ph.file);const path="firearms/"+item.fastbound_item_id+"/"+crypto.randomUUID()+".webp";
        $(panel,"firearmPhotoStatus").textContent="Uploading photo "+(n+1)+" of "+photos.length+"…";
        const {error:uploadError}=await client.storage.from("gac-product-images").upload(path,prepared.blob,{contentType:prepared.type,upsert:false});if(uploadError)throw uploadError;
        ph.path=path;paths.push(path);
      }catch(error){$(panel,"firearmPhotoStatus").textContent=error.message||"Photo upload failed. Try a smaller JPG, PNG, or WebP.";throw error;}
    }
    const {data,error}=await client.functions.invoke("gac-firearms-admin",{body:{action:"update",itemId:item.fastbound_item_id,priceCents,salePriceCents,description:$(panel,"firearmDescription").value,published:$(panel,"firearmPublished").checked,photoPath:paths[0]||null,photoPaths:paths,specs,restrictedStates}});
    if(error)throw error;if(data?.error)throw Error(data.error);
    $(panel,"firearmPhotoStatus").textContent=paths.length?paths.length+" photo(s) saved with listing.":"";await loadItems();
    $(panel,"firearmEditStatus").textContent="Listing saved. Public details do not include the serial number.";status("Firearm listing saved.");
  });};
  $(panel,"firearmOrdersRefresh").onclick=()=>action(loadOrders);
  $(panel,"firearmPricingSave").onclick=()=>action(savePricing);
  return {async sync(isOwner){if(owner!==isOwner){epoch++;owner=isOwner;}if(!owner)return;await loadItems();await loadOrders();try{await loadPricing()}catch(error){$(panel,"firearmPricingStatus").textContent=error.message||"Pricing settings could not be loaded.";}},async refreshIndicator(){if(!owner)return;const version=epoch,data=await read("orders");if(!owner||version!==epoch)return;onNewOrders((data.orders||[]).filter(order=>order.review_status==="pending_review").length);},
    clear(){epoch++;owner=false;onNewOrders(0);items=[];orders=[];$(panel,"firearmPick").replaceChildren();$(panel,"firearmOrders").replaceChildren();$(panel,"firearmTaxShipping").checked=false;$(panel,"firearmSyncStatus").textContent="";$(panel,"firearmPricingStatus").textContent="";clearPhotos();edit(null);}};
}
