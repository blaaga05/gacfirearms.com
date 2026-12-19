import {parsePrice,money} from './merch-cart.mjs?v=20261024-ga-destination-tax2';

// Owner "Products" screen: a list of products on the left, one flat editor on the right (no dropdown arrows).
const CSS=`
.pw{max-width:1180px}.pw-top{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 16px}.pw-top input[type=search]{flex:1 1 220px;min-width:0;margin:0}.pw-top button{margin:0}
.pw-grid{display:grid;grid-template-columns:minmax(260px,340px) minmax(0,1fr);gap:20px;align-items:start}
.pw-list{display:grid;gap:8px;max-height:78vh;overflow:auto;padding-right:2px}
.pw-item{display:grid;grid-template-columns:56px minmax(0,1fr);gap:12px;align-items:center;padding:10px;border:1px solid #2f3d32;border-radius:10px;background:#0c130e;color:inherit;text-align:left;cursor:pointer;margin:0;width:100%}
.pw-item.on{border-color:#d4b466;background:#1b1a10}.pw-thumb{width:56px;height:56px;border-radius:8px;background:#080d09 center/cover no-repeat;border:1px solid #26332a}
.pw-name{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.pw-meta{font-size:12px;color:#9fb09a;display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:3px}
.pw-chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:700}.pw-live{background:#18331f;color:#a8e6b4}.pw-hidden{background:#2a2a2a;color:#c9c9c9}.pw-need{background:#3a1b18;color:#ffb4a8}
.pw-editor{border:1px solid #2f3d32;border-radius:12px;background:#0f1711;padding:20px 22px;min-width:0}
.pw-editor h2{margin:0 0 4px;font-size:22px}.pw-editor .pw-sub{margin:0 0 18px;color:#9fb09a;font-size:13px}
.pw-sec{padding:16px 0;border-top:1px solid #26332a}.pw-sec:first-of-type{border-top:0;padding-top:0}.pw-sec h3{margin:0 0 10px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#d4b466}
.pw-row{display:grid;grid-template-columns:1fr 1fr;gap:14px}.pw-editor label{display:block;margin:0 0 5px;font-size:13px;color:#c9dcc2}.pw-editor input[type=text],.pw-editor input[type=number],.pw-editor input:not([type]),.pw-editor textarea{width:100%;box-sizing:border-box;margin:0 0 12px}
.pw-photo{display:grid;grid-template-columns:150px minmax(0,1fr);gap:16px;align-items:start}.pw-photo-box{width:150px;height:150px;border-radius:10px;background:#080d09 center/contain no-repeat;border:1px solid #26332a}
.pw-seg{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 4px}.pw-seg button,.pw-quick button{margin:0;padding:8px 14px;min-height:38px}.pw-seg button[aria-pressed=true]{background:#332a18;border-color:#d4b466;color:#fff2ce}
.pw-chips{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}.pw-opt{display:inline-flex;align-items:center;gap:6px;padding:5px 6px 5px 12px;border:1px solid #405140;border-radius:999px;background:#0a100c}.pw-opt button{margin:0;padding:0;width:24px;height:24px;min-height:0;min-width:0;border-radius:50%;line-height:1;background:transparent;border:0;color:#ffb4a8;font-size:16px}
.pw-quick{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.pw-add{display:flex;gap:8px;margin:8px 0 0}.pw-add input{margin:0!important;flex:1 1 auto}.pw-add button{margin:0}
.pw-switch{display:flex;align-items:center;gap:12px}.pw-switch button{margin:0;min-width:120px}.pw-switch button[aria-checked=true]{background:#245c3b;border-color:#65b582;color:#fff}.pw-switch button[aria-checked=false]{background:#2a2a2a}
.pw-bar{position:sticky;bottom:0;display:flex;gap:12px;flex-wrap:wrap;align-items:center;margin:18px -22px -20px;padding:14px 22px;background:#0f1711;border-top:1px solid #2f3d32;border-radius:0 0 12px 12px}.pw-bar button{margin:0}.pw-msg{font-size:13px;color:#c9dcc2;flex:1 1 200px}

.pw-photos{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 12px}.pw-ph{width:132px;border:1px solid #2f3d32;border-radius:10px;padding:6px;background:#0a100c}.pw-ph img{display:block;width:100%;height:96px;object-fit:contain;background:#fff;border-radius:6px}.pw-ph p{margin:5px 0;font-size:12px;color:#c9dcc2}.pw-ph div{display:flex;gap:4px;flex-wrap:wrap}.pw-ph button{margin:0;padding:4px 7px;min-height:0;font-size:12px}.pw-ph.main{border-color:#d4b466}
.pw-specs{display:grid;gap:8px;margin:0 0 10px}.pw-spec{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr) auto;gap:8px;align-items:center}.pw-spec input{margin:0!important}.pw-spec button{margin:0;padding:0;width:34px;height:34px;min-height:0;min-width:0;border-radius:50%;background:transparent;border:1px solid #4a3330;color:#ffb4a8}
.pw-paste{margin:10px 0 0}.pw-paste summary{cursor:pointer;color:#c9dcc2;font-size:13px}.pw-paste textarea{margin:8px 0!important}
@media(max-width:900px){.pw-grid{grid-template-columns:1fr}.pw-list{max-height:none;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}.pw-editor{padding:16px}.pw-bar{margin:18px -16px -16px;padding:12px 16px}}
@media(max-width:560px){.pw-row,.pw-photo{grid-template-columns:1fr}.pw-photo-box{width:100%;height:200px}}`;
const SIZE_SHORTCUTS=['S','M','L','XL','2XL','3XL','One size'];

// Every product photo is saved as WebP (at most 1600px) to keep storage small, whatever format it was chosen in.
async function preparePhoto(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error(file.name+': choose a JPG, PNG or WebP photo. (iPhone HEIC photos need to be exported as JPG first.)');
 if(file.size>30*1024*1024)throw Error(file.name+' is over 30 MB. Choose a smaller photo.');
 if(typeof createImageBitmap!=='function'){if(file.type==='image/webp'&&file.size<=5242880)return file;throw Error('This browser cannot convert photos to WebP. Try Chrome.')}
 let bitmap;try{bitmap=await createImageBitmap(file)}catch{throw Error(file.name+' could not be opened. Save it as JPG, PNG or WebP and try again.')}
 try{const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=c.getContext('2d');if(!ctx)throw Error('The photo could not be prepared.');ctx.drawImage(bitmap,0,0,c.width,c.height);
  const blob=await new Promise(r=>c.toBlob(r,'image/webp',0.82));if(!blob||blob.type!=='image/webp')throw Error('This browser could not save the photo as WebP. Try Chrome.');if(blob.size>5242880)throw Error(file.name+' is still over 5 MB after resizing.');return blob}
 finally{bitmap.close?.()}
}
// "LABEL: value" lines (as copied from a distributor page) become spec rows.
export function parseSpecText(text){const out=[];for(const raw of String(text||'').split(/\r?\n/)){const line=raw.trim();if(!line)continue;const i=line.indexOf(':');let label,value;if(i>0){label=line.slice(0,i).trim();value=line.slice(i+1).trim()}else{label=line;value=''}
 if(label===label.toUpperCase()&&/[A-Z]/.test(label))label=label.toLowerCase().replace(/(^|[\s/-])([a-z])/g,(m,a,b)=>a+b.toUpperCase());out.push({label:label.slice(0,60),value:value.slice(0,200)})}return out}

export function mountMerchAdmin({client,addAdmin,action,status}){
 const panel=addAdmin('merch','Products & inventory','<div class="card product-workspace pw"><h2>Products</h2><p>Apparel and accessories sold on the public store. Stock counts live on the Stock tab. Regulated firearms stay in Firearms &amp; Compliance. <a href="/#merch" target="_blank" rel="noopener">View public product pages ↗</a></p><div id="pwMount"></div></div>');
 const mount=panel.querySelector('#pwMount');
 const el=(t,text,cls)=>{const e=document.createElement(t);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
 const read=async q=>{const{data,error}=await q;if(error)throw error;return data};
 mount.append(el('style',CSS));
 let owner=false,epoch=0,rows=[],selected=null,draft=null,filter='';
 const top=el('div',undefined,'pw-top'),search=el('input');search.type='search';search.placeholder='Search products…';const addBtn=el('button','+ Add product','secondary');addBtn.type='button';top.append(search,addBtn);
 const grid=el('div',undefined,'pw-grid'),list=el('div',undefined,'pw-list'),editor=el('div',undefined,'pw-editor');grid.append(list,editor);mount.append(top,grid);
 const blank=()=>({name:'',description:'',price:'',category:'merch',sizes:['One size'],shipping:'0.00',images:[],specs:[],published:false});
 const fromRow=p=>({name:p.name||'',description:p.description||'',price:p&&!p.price_pending?(p.price_cents/100).toFixed(2):'',category:p.category||'merch',sizes:[...(p.sizes||['One size'])],shipping:((p.shipping_cents||0)/100).toFixed(2),images:(p.images&&p.images.length)?[...p.images]:(p.image_path?[p.image_path]:[]),specs:Array.isArray(p.specs)?p.specs.map(x=>({label:String(x?.label||''),value:String(x?.value||'')})):[],published:!!p.published});
 const thumb=(url,cls)=>{const d=el('div',undefined,cls);if(url)d.style.backgroundImage='url("'+String(url).replace(/"/g,'%22')+'")';return d};
 function renderList(){list.replaceChildren();const q=filter.toLowerCase();const shown=rows.filter(p=>!q||p.name.toLowerCase().includes(q));
  if(!shown.length)list.append(el('p',rows.length?'No matching products.':'No products yet. Use “Add product”.','small'));
  for(const p of shown){const b=el('button',undefined,'pw-item'+(p.id===selected?' on':''));b.type='button';const info=el('div');info.append(el('div',p.name,'pw-name'));const meta=el('div',undefined,'pw-meta');
   if(!p.price_pending)meta.append(el('span',money(p.price_cents)));meta.append(el('span',p.category==='accessories'?'Accessories':p.category==='optics'?'Optics':'Apparel & gear'),el('span',p.published?'Live':'Hidden','pw-chip '+(p.published?'pw-live':'pw-hidden')),el('span',(p.sizes||[]).length+(((p.sizes||[]).length===1)?' option':' options')));
   if(p.price_pending)meta.append(el('span','Price needed','pw-chip pw-need'));info.append(meta);b.append(thumb(p.images?.[0]||p.image_path,'pw-thumb'),info);b.onclick=()=>pick(p.id);list.append(b);}}
 function pick(id){selected=id;draft=id?fromRow(rows.find(p=>p.id===id)):blank();renderList();renderEditor();}
 function field(label,input){const w=el('div');w.append(el('label',label),input);return w}
 function input(type,value,attrs={}){const i=el('input');i.type=type;i.value=value;for(const [k,v] of Object.entries(attrs))i.setAttribute(k,v);return i}
 function renderEditor(){editor.replaceChildren();if(!draft){editor.append(el('p','Choose a product on the left, or add a new one.','small'));return}
  const isNew=!selected;editor.append(el('h2',isNew?'New product':draft.name||'Product'),el('p',isNew?'Not on the store until you switch it Live and save.':'Changes apply to the store when you press Save.','pw-sub'));
  // Photos (first = main). New photos are converted to WebP and upload as soon as they are chosen.
  const photo=el('section',undefined,'pw-sec');photo.append(el('h3','Photos'));const grid_=el('div',undefined,'pw-photos');
  const drawPhotos=()=>{grid_.replaceChildren();if(!draft.images.length)grid_.append(el('p','No photos yet. The first photo is the main one on the store.','small'));
   draft.images.forEach((url,i)=>{const box=el('div',undefined,'pw-ph'+(i===0?' main':''));const im=el('img');im.src=url;im.alt='Product photo '+(i+1);const row=el('div');
    if(i>0){const m=el('button','Make main','secondary');m.type='button';m.onclick=()=>{draft.images.unshift(draft.images.splice(i,1)[0]);drawPhotos()};row.append(m)}
    if(i>0){const l=el('button','←','secondary');l.type='button';l.setAttribute('aria-label','Move photo '+(i+1)+' left');l.onclick=()=>{[draft.images[i-1],draft.images[i]]=[draft.images[i],draft.images[i-1]];drawPhotos()};row.append(l)}
    const x=el('button','Remove','secondary');x.type='button';x.onclick=()=>{draft.images.splice(i,1);drawPhotos()};row.append(x);
    box.append(im,el('p',i===0?'Main photo':'Photo '+(i+1)),row);grid_.append(box)})};drawPhotos();
  const file=input('file','');file.accept='image/png,image/jpeg,image/webp';file.multiple=true;file.style.margin='0 0 8px';const up=el('p','Choose one or more photos (up to 10). JPG, PNG or WebP; each is saved as WebP automatically.','small');up.setAttribute('role','status');up.setAttribute('aria-live','polite');
  file.onchange=()=>action(async()=>{const files=[...(file.files||[])];file.value='';if(!files.length)return;const room=10-draft.images.length;if(room<1){up.textContent='10 photos is the limit. Remove one first.';return}
   const version=epoch,editing=selected,target=draft;let done=0;
   for(const f of files.slice(0,room)){up.textContent='Converting and uploading '+(done+1)+' of '+Math.min(files.length,room)+'…';const blob=await preparePhoto(f);const path='products/'+crypto.randomUUID()+'.webp';
    const res=await client.storage.from('gac-product-images').upload(path,blob,{contentType:'image/webp',upsert:false,cacheControl:'31536000'});if(res.error){up.textContent='Upload failed: '+res.error.message;throw res.error}
    if(!owner||version!==epoch||editing!==selected||target!==draft){up.textContent='Upload finished, but you switched products. Choose the photos again.';return}
    target.images.push(client.storage.from('gac-product-images').getPublicUrl(path).data.publicUrl);done++;drawPhotos()}
   up.textContent=done+' photo'+(done===1?'':'s')+' added as WebP'+(files.length>room?' (only '+room+' fit)':'')+'. Press Save to apply.'});
  const link=input('text','',{maxlength:'2000',placeholder:'https://… or /assets/ path'});const lb=el('button','Add link','secondary');lb.type='button';
  lb.onclick=()=>action(async()=>{const v=link.value.trim();if(!v)return;if(!v.startsWith('/assets/')&&!/^https:\/\/[^\s]+$/.test(v))throw Error('Use an HTTPS photo link or a path beginning /assets/.');if(draft.images.length>=10)throw Error('10 photos is the limit.');draft.images.push(v);link.value='';drawPhotos()});
  const lrow=el('div',undefined,'pw-add');lrow.append(link,lb);
  photo.append(grid_,field('Upload photos',file),up,el('label','…or add a photo link'),lrow);
  // Basics
  const basics=el('section',undefined,'pw-sec');basics.append(el('h3','Details'));const name=input('text',draft.name,{maxlength:'120'});name.oninput=()=>{draft.name=name.value};
  const seg=el('div',undefined,'pw-seg');const segBtns=[['merch','Apparel & gear'],['accessories','Accessories'],['optics','Optics']].map(([v,t])=>{const b=el('button',t,'secondary');b.type='button';b.onclick=()=>{draft.category=v;paint()};seg.append(b);return[v,b]});const paint=()=>{for(const[v,b]of segBtns)b.setAttribute('aria-pressed',String(draft.category===v))};paint();
  const desc=el('textarea');desc.maxLength=3000;desc.rows=4;desc.value=draft.description;desc.oninput=()=>{draft.description=desc.value};
  basics.append(field('Product name',name),el('label','Store section'),seg,el('div',undefined),field('Description',desc));basics.querySelector('.pw-seg').style.marginBottom='14px';
  // Money
  const money_=el('section',undefined,'pw-sec');money_.append(el('h3','Price & shipping'));const price=input('number',draft.price,{min:'0.01',max:'100000',step:'0.01',placeholder:'0.00'});price.oninput=()=>{draft.price=price.value};const ship=input('number',draft.shipping,{min:'0',max:'1000',step:'0.01'});ship.oninput=()=>{draft.shipping=ship.value};
  const mr=el('div',undefined,'pw-row');mr.append(field('Price ($)',price),field('Shipping per item ($)',ship));money_.append(mr,el('p','Shipping is multiplied by quantity. Georgia sales tax is figured from the delivery address at checkout; out-of-state orders are not charged Georgia sales tax.','small'));
  // Options
  const opts=el('section',undefined,'pw-sec');opts.append(el('h3','Options / sizes'));const chips=el('div',undefined,'pw-chips');
  const drawChips=()=>{chips.replaceChildren();for(const s of draft.sizes){const c=el('span',undefined,'pw-opt');c.append(document.createTextNode(s));const x=el('button','×');x.type='button';x.setAttribute('aria-label','Remove '+s);x.onclick=()=>{draft.sizes=draft.sizes.filter(v=>v!==s);drawChips()};c.append(x);chips.append(c)}if(!draft.sizes.length)chips.append(el('span','Add at least one option.','small'))};drawChips();
  const addOpt=v=>{v=v.trim();if(!v)return;if(v.length>30)throw Error('Options can be up to 30 characters.');if(draft.sizes.includes(v))return;if(draft.sizes.length>=20)throw Error('Up to 20 options.');draft.sizes=[...draft.sizes,v];drawChips()};
  const quick=el('div',undefined,'pw-quick');quick.append(el('span','Quick add:','small'));for(const s of SIZE_SHORTCUTS){const b=el('button',s,'secondary');b.type='button';b.onclick=()=>action(async()=>addOpt(s));quick.append(b)}
  const add=el('div',undefined,'pw-add');const oi=input('text','',{maxlength:'30',placeholder:'Type an option such as Black or 10-pack, then press Add'});const ob=el('button','Add','secondary');ob.type='button';const doAdd=()=>action(async()=>{addOpt(oi.value);oi.value='';oi.focus()});ob.onclick=doAdd;oi.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();doAdd()}};add.append(oi,ob);
  opts.append(chips,quick,add,el('p','Use sizes like S or XL for apparel, or a clear option name for other products. Each option gets its own stock count on the Stock tab.','small'));
  // Specifications
  const spec=el('section',undefined,'pw-sec');spec.append(el('h3','Specifications'));const specList=el('div',undefined,'pw-specs');
  const drawSpecs=()=>{specList.replaceChildren();if(!draft.specs.length)specList.append(el('p','No specs yet. Add rows, or paste a spec list below.','small'));
   draft.specs.forEach((r,i)=>{const row=el('div',undefined,'pw-spec');const l=input('text',r.label,{maxlength:'60',placeholder:'Spec, e.g. Magnification','aria-label':'Spec name '+(i+1)});l.oninput=()=>{r.label=l.value};const v=input('text',r.value,{maxlength:'200',placeholder:'Value, e.g. 1-6x24mm','aria-label':'Spec value '+(i+1)});v.oninput=()=>{r.value=v.value};
    const x=el('button','×');x.type='button';x.setAttribute('aria-label','Remove spec '+(i+1));x.onclick=()=>{draft.specs.splice(i,1);drawSpecs()};row.append(l,v,x);specList.append(row)})};drawSpecs();
  const addSpec=el('button','+ Add spec row','secondary');addSpec.type='button';addSpec.onclick=()=>action(async()=>{if(draft.specs.length>=40)throw Error('Up to 40 spec rows.');draft.specs.push({label:'',value:''});drawSpecs();specList.querySelector('.pw-spec:last-child input')?.focus()});
  const paste=el('details',undefined,'pw-paste');paste.append(el('summary','Paste a spec list'));const pt=el('textarea');pt.rows=6;pt.placeholder='One per line, e.g.\nMANUFACTURER: SIG SAUER\nMAGNIFICATION: 1X - 6X X 24mm';const pb=el('button','Add these specs','secondary');pb.type='button';
  pb.onclick=()=>action(async()=>{const rows_=parseSpecText(pt.value);if(!rows_.length)throw Error('Paste lines like “Weight: 18.5 oz.”');if(draft.specs.length+rows_.length>40)throw Error('Up to 40 spec rows.');draft.specs.push(...rows_);pt.value='';paste.open=false;drawSpecs()});
  paste.append(pt,pb);spec.append(specList,addSpec,paste,el('p','Specs show as a table on the product’s page, in this order.','small'));
  // Visibility
  const vis=el('section',undefined,'pw-sec');vis.append(el('h3','Store visibility'));const sw=el('div',undefined,'pw-switch');const sb=el('button');sb.type='button';sb.setAttribute('role','switch');const sn=el('span');const paintSw=()=>{sb.setAttribute('aria-checked',String(draft.published));sb.textContent=draft.published?'Live':'Hidden';sn.textContent=draft.published?'Customers can see and buy this product.':'Only you can see this product.'};paintSw();sb.onclick=()=>{draft.published=!draft.published;paintSw()};sw.append(sb,sn);vis.append(sw);
  // Save bar
  const bar=el('div',undefined,'pw-bar');const save=el('button',isNew?'Create product':'Save product');save.type='button';const discard=el('button','Discard changes','secondary');discard.type='button';const msg=el('span','','pw-msg');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');
  discard.onclick=()=>{draft=selected?fromRow(rows.find(p=>p.id===selected)):blank();renderEditor()};
  save.onclick=()=>action(async()=>{if(!owner)throw Error('Owner access required.');const p=draft;const sizes=[...new Set(p.sizes.map(x=>x.trim()).filter(Boolean))];if(!p.name.trim())throw Error('Enter a product name.');if(!sizes.length||sizes.length>20||sizes.some(x=>x.length>30))throw Error('Add 1–20 options, up to 30 characters each.');const images=p.images.filter(Boolean);if(!images.length)throw Error('Add at least one photo.');const specs=p.specs.map(r=>({label:r.label.trim(),value:r.value.trim()})).filter(r=>r.label||r.value);if(specs.some(r=>!r.label))throw Error('Every spec needs a name.');const shipping=String(p.shipping);if(!/^(?:\d{1,4})(?:\.\d{1,2})?$/.test(shipping)||Number(shipping)>1000)throw Error('Enter shipping from $0 to $1,000.');
   const product={name:p.name.trim(),description:p.description.trim(),price_cents:parsePrice(p.price),price_pending:false,category:p.category,sizes,image_path:images[0],images,specs,published:p.published,shipping_cents:Math.round(Number(shipping)*100)};const version=epoch;
   const saved=await read(selected?client.from('gac_merch_products').update(product).eq('id',selected).select('id').single():client.from('gac_merch_products').insert(product).select('id').single());if(!owner||version!==epoch)return;selected=saved.id;await load();status('Product saved.');const m=editor.querySelector('.pw-msg');if(m)m.textContent='Saved.';});
  bar.append(save,discard,msg);editor.append(photo,basics,money_,opts,spec,vis,bar);
 }
 async function load(){const version=epoch,data=await read(client.from('gac_merch_products').select('*').order('sort_order').order('created_at'));if(!owner||version!==epoch)return;rows=data;const keep=rows.find(p=>p.id===selected);if(keep){draft=fromRow(keep)}else if(!selected&&draft){/* keep unsaved new product */}else{selected=rows[0]?.id||null;draft=rows[0]?fromRow(rows[0]):blank()}renderList();renderEditor();}
 search.oninput=()=>{filter=search.value.trim();renderList()};addBtn.onclick=()=>pick(null);
 return {sync(isOwner){if(owner!==isOwner){epoch++;owner=isOwner}if(owner)return load();return Promise.resolve()},clear(){epoch++;owner=false;rows=[];selected=null;draft=null;list.replaceChildren();editor.replaceChildren();}};
}
