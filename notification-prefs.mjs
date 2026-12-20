// "My notifications": three member switches, saved immediately through one server function.
const ITEMS=[
  ['push_announcements_enabled','New group and announcement alerts','When GAC posts a new group or sends a message to all members.'],
  ['push_messages_enabled','Private message alerts','When GAC sends you a private message.'],
  ['recognition_reminders_enabled','10-minute recognition reminder','A heads-up 10 minutes before a recognition you have a number in.']
];
export function mountNotificationPrefs({host,client,before,onStatus=()=>{}}){
  const card=document.createElement('div');card.id='memberNotificationPrefs';card.className='member-notification-prefs';
  const h=document.createElement('h3');h.textContent='My notifications';
  const intro=document.createElement('p');intro.className='small';intro.textContent='Choose which push notifications you get. Your recognition result alert always arrives if you are selected.';
  const list=document.createElement('div');
  const msg=document.createElement('p');msg.className='small';msg.setAttribute('role','status');
  card.append(h,intro,list,msg);
  if(before)before.before(card);else host.append(card);
  const boxes={};
  for(const [key,label,help] of ITEMS){
    const l=document.createElement('label');l.className='check';
    const c=document.createElement('input');c.type='checkbox';c.checked=true;c.disabled=true;c.dataset.pref=key;
    const s=document.createElement('span');const b=document.createElement('strong');b.textContent=label;s.append(b,document.createElement('br'),document.createTextNode(help));
    l.append(c,s);list.append(l);boxes[key]=c;
    c.onchange=()=>save(c);
  }
  const values=()=>({p_reminders:boxes.recognition_reminders_enabled.checked,p_messages:boxes.push_messages_enabled.checked,p_announcements:boxes.push_announcements_enabled.checked});
  async function save(changed){
    const was=!changed.checked;Object.values(boxes).forEach(x=>x.disabled=true);msg.textContent='Saving…';
    try{
      const {data,error}=await client.rpc('gac_set_my_push_preferences',values());
      if(error)throw error;
      for(const k of Object.keys(boxes))if(data&&typeof data[k]==='boolean')boxes[k].checked=data[k];
      msg.textContent='Saved.';onStatus('Notification choices saved.');
    }catch(e){changed.checked=was;msg.textContent='Could not save. Try again.';}
    finally{Object.values(boxes).forEach(x=>x.disabled=false);}
  }
  async function load(){
    try{
      const {data:{user}}=await client.auth.getUser();if(!user)return;
      const {data,error}=await client.from('gac_profiles').select('recognition_reminders_enabled,push_messages_enabled,push_announcements_enabled').eq('user_id',user.id).single();
      if(error)throw error;
      for(const k of Object.keys(boxes)){boxes[k].checked=data[k]!==false;boxes[k].disabled=false;}
    }catch(e){msg.textContent='Could not load your choices.';}
  }
  return {load,card};
}
