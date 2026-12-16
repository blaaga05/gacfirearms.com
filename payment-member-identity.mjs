const statusLabels={review:'Needs review',paid:'Paid',credited:'Verified',capturedPendingSettlement:'Captured',settledSuccessfully:'Settled',voided:'Voided',refundPendingSettlement:'Refund pending',refundSettledSuccessfully:'Refunded',FDSAuthorizedPendingReview:'Held for review',FDSPendingReview:'Held for review',declined:'Declined',expired:'Expired',partially_refunded:'Partial refund'};
export function paymentActivityPage(rows,query='',page=0,size=5,collection=''){const q=query.trim().toLowerCase(),selected=String(collection||'');const matches=rows.filter(r=>(!selected||r.collection===selected)&&(!q||[r.callsign,r.full_name,r.contact_email,r.collection,r.transaction_id,...(r.numbers||[])].join(' ').toLowerCase().includes(q)));const pages=Math.max(1,Math.ceil(matches.length/size)),index=Math.max(0,Math.min(page,pages-1));return {rows:matches.slice(index*size,index*size+size),total:matches.length,pages,page:index};}
export function appendPaymentIdentity({row,record:r,openMember,messageMember}){
 const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e;};
 const disclosure=el('details',''),summary=el('summary',''),body=el('div','');disclosure.className='payment-transaction';summary.className='payment-transaction-summary';body.className='payment-transaction-details';summary.title='Open transaction details';
 const name=el('strong',r.callsign||'Member');name.className='payment-transaction-name';
 const numbers=(r.numbers||[]).map(n=>'#'+n).join(', '),group=el('span',r.collection+(numbers?' · '+numbers:''));group.className='payment-transaction-group';
 const amount=el('span',new Intl.NumberFormat('en-US',{style:'currency',currency:r.currency||'USD'}).format(r.amount_cents/100));amount.className='payment-transaction-amount';
 const status=el('span',statusLabels[r.status]||String(r.status||'review').replaceAll('_',' '));status.className='payment-transaction-status';summary.append(name,group,amount,status);
 const reference=el('p','Transaction '+r.transaction_id+(r.observed_at?' · '+new Date(r.observed_at).toLocaleString():r.created_at?' · '+new Date(r.created_at).toLocaleString():''));reference.className='small';body.append(reference);
 const actions=el('div','');actions.className='payment-row-actions';const message=el('button','Message '+(r.callsign||'member'));message.type='button';message.className='secondary';message.disabled=!r.member_id;message.onclick=()=>messageMember(r.member_id);actions.append(message);body.append(actions);
 disclosure.append(summary,body);row.append(disclosure);return body;
}
