// Owner-only header touches: a compact "Owner" button in the primary tab row that
// opens the owner menu as a dropdown, a gold trim line on the header and an OWNER
// plate by the logo. Purely visual: owner access is still enforced by the database.
const CSS=`
header.member-masthead.owner-mode::before{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,#6b5a30,#c6a65a 50%,#6b5a30);pointer-events:none}
header.member-masthead.owner-mode::after{content:"";position:absolute;left:0;top:0;width:22%;height:2px;background:linear-gradient(90deg,transparent,#fff3cf,transparent);pointer-events:none;animation:gacOwnerGlint 7s ease-in-out infinite}
@keyframes gacOwnerGlint{0%{transform:translateX(-100%)}55%,100%{transform:translateX(560%)}}
@media(prefers-reduced-motion:reduce){header.member-masthead.owner-mode::after{display:none}}
.member-masthead .member-brand{position:relative}
.owner-plate{position:absolute;right:0;bottom:-3px;padding:2px 6px;border-radius:3px;background:linear-gradient(135deg,#ecd8a2,#c6a65a);color:#15120a;font:700 9px/1.2 Arial,sans-serif;letter-spacing:.18em;pointer-events:none;box-shadow:0 1px 4px #000a}
.owner-plate[hidden]{display:none!important}
header.member-masthead .member-primary-tabs .owner-chip{position:relative;flex:none;max-width:none;display:inline-flex;align-items:center;gap:7px;margin:0;padding:0 16px;border:1px solid #8a7440;border-radius:999px;background:#15120a;color:#e8d29a;font-size:13px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;cursor:pointer}
header.member-masthead .member-primary-tabs .owner-chip:hover,header.member-masthead .member-primary-tabs .owner-chip[aria-expanded="true"]{background:#2a2210;border-color:#c6a65a;color:#fff2ce}
.owner-chip svg{width:15px;height:15px;flex:none}
.owner-chip-count{position:absolute;top:-7px;right:-7px;min-width:19px;height:19px;padding:0 5px;border:2px solid #090c0a;border-radius:99px;background:#c6a65a;color:#15120a;font-size:10px;font-weight:800;letter-spacing:0;display:grid;place-items:center;line-height:1}
.owner-chip-count[hidden]{display:none!important}
.owner-chip[hidden]{display:none!important}
header.member-masthead .owner-drop{position:absolute;top:calc(100% + 6px);right:clamp(12px,4vw,56px);z-index:60;width:min(360px,calc(100vw - 24px));max-height:min(72vh,640px);overflow:auto;padding:6px 8px;border:1px solid #c6a65a;border-radius:10px;background:#111915;box-shadow:0 18px 48px #000c}
header.member-masthead .owner-drop:not(.open){display:none!important}
header.member-masthead .owner-drop .member-menu-panel{display:block;position:static;width:auto;max-height:none;overflow:visible;padding:0;border:0;background:none;box-shadow:none}
header.member-masthead .owner-drop .admin-menu-link{font-size:14px!important;padding:9px 12px!important}
header.member-masthead .owner-drop-top{position:sticky;top:-6px;z-index:1;display:flex;align-items:center;justify-content:space-between;margin:-6px -8px 4px;padding:6px 6px 6px 14px;border-bottom:1px solid #3a3320;background:#111915;color:#d4b466;font:800 11px/1 Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase}
header.member-masthead .owner-drop-close{display:grid;place-items:center;width:40px;height:40px;margin:0;padding:0;border:1px solid #6b5a30;border-radius:8px;background:#15120a;color:#e8d29a;font-size:22px;line-height:1;cursor:pointer}
header.member-masthead .owner-drop-close:hover{background:#2a2210;color:#fff2ce}
.owner-scrim{position:fixed;inset:0;z-index:49;background:rgba(0,0,0,.35);-webkit-tap-highlight-color:transparent}
.owner-scrim[hidden]{display:none!important}
@media(max-width:760px){header.member-masthead .owner-drop{left:10px;right:auto;width:calc(100vw - 76px)}header.member-masthead .member-primary-tabs .owner-chip{padding:0 12px;font-size:12px}header.member-masthead .member-primary-tabs .owner-chip .owner-chip-word{display:none}.owner-plate{font-size:8px;bottom:-11px;padding:1px 5px}}
`;
const SHIELD='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.5l7.5 2.8v5.9c0 4.6-3.2 8.4-7.5 10.3-4.3-1.9-7.5-5.7-7.5-10.3V5.3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 12l2.4 2.4 4.6-4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function mountOwnerHeader({doc=document,header,primaryNav,ownerMenu,ownerNav}){
 if(!header||!primaryNav||!ownerMenu||!ownerNav)return null;
 const style=doc.createElement('style');style.textContent=CSS;doc.head.append(style);
 const chip=doc.createElement('button');chip.type='button';chip.className='owner-chip';chip.hidden=true;
 chip.setAttribute('aria-controls',ownerNav.id||'ownerNavItems');chip.setAttribute('aria-expanded','false');chip.setAttribute('aria-haspopup','true');
 chip.innerHTML=SHIELD+'<span class="owner-chip-word">Owner</span><span class="owner-chip-count" hidden></span>';
 const count=chip.querySelector('.owner-chip-count');
 primaryNav.append(chip);
 const brand=header.querySelector('.member-brand');const plate=doc.createElement('span');plate.className='owner-plate';plate.textContent='OWNER';plate.hidden=true;plate.setAttribute('aria-hidden','true');brand?.append(plate);
 ownerMenu.classList.add('owner-drop');header.append(ownerMenu);
 // Close row at the top of the dropdown, and a see-through layer behind it: a tap
 // anywhere outside the menu (including the open strip on the right on phones)
 // only closes the menu and never selects whatever is underneath.
 const top=doc.createElement('div');top.className='owner-drop-top';top.innerHTML='<span>Owner menu</span>';
 const close=doc.createElement('button');close.type='button';close.className='owner-drop-close';close.setAttribute('aria-label','Close owner menu');close.textContent='\u00d7';top.append(close);ownerMenu.prepend(top);
 const scrim=doc.createElement('div');scrim.className='owner-scrim';scrim.hidden=true;scrim.setAttribute('aria-hidden','true');doc.body.append(scrim);
 let open=false;
 const current=()=>{const a=ownerNav.querySelector('.admin-menu-link.active');return a?(a.dataset.panelLabel||'').trim():''};
 const set=v=>{open=!!v&&!ownerMenu.hidden;ownerMenu.classList.toggle('open',open);scrim.hidden=!open;chip.setAttribute('aria-expanded',String(open));};
 const paint=()=>{
  const isOwner=!ownerMenu.hidden;chip.hidden=!isOwner;plate.hidden=!isOwner;header.classList.toggle('owner-mode',isOwner);if(!isOwner&&open)set(false);
  let n=0;for(const b of ownerNav.querySelectorAll('.admin-menu-heading .admin-new-indicator:not([hidden])'))n+=Number(b.textContent)||1;
  count.hidden=!n;count.textContent=n>99?'99+':String(n);
  const c=current();const label='Owner menu'+(c?', showing '+c:'')+(n?', '+n+' need attention':'');chip.setAttribute('aria-label',label);chip.title=c?'Owner · '+c:'Owner menu';
 };
 chip.addEventListener('click',e=>{e.stopPropagation();set(!open)});
 ownerNav.addEventListener('click',e=>{if(e.target.closest('.admin-menu-link'))set(false)});
 close.addEventListener('click',e=>{e.stopPropagation();set(false);chip.focus()});
 // Capture phase: runs before any button or link on the page sees the tap.
 // Only real taps close the menu: the site's background auto-refresh uses programmatic
 // button.click() calls, which must neither close the menu nor be swallowed here.
 doc.addEventListener('click',e=>{if(!e.isTrusted)return;if(open&&!ownerMenu.contains(e.target)&&!chip.contains(e.target)){e.preventDefault();e.stopPropagation();set(false)}},true);
 doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&open){set(false);chip.focus()}});
 const mo=new MutationObserver(paint);
 mo.observe(ownerMenu,{attributes:true,attributeFilter:['hidden']});
 mo.observe(ownerNav,{attributes:true,childList:true,characterData:true,subtree:true,attributeFilter:['class','hidden']});
 paint();
 return {chip,plate,scrim,close,paint,set,isOpen:()=>open};
}
