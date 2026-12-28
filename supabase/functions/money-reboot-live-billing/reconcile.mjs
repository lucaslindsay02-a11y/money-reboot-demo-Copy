import {events,account,amounts,complete,ensure,priceMatches,ref,sessionFor} from './checkout.mjs';

const live=(obj,id)=>ensure(obj?.livemode===true&&obj.id===id);
const invoiceSub=inv=>ref(inv?.parent?.subscription_details?.subscription??inv?.subscription);
// Only the current full-period line for this exact item can establish access.
function invoiceMatches(invoice,row,sub,item){
  if(!invoice||invoice.livemode!==true||!/^in_[a-zA-Z0-9]+$/.test(invoice.id)||invoice.status!=='paid'||
    invoice.currency!=='usd'||invoiceSub(invoice)!==sub.id||ref(invoice.customer)!==ref(sub.customer)||
    invoice.paid_out_of_band||invoice.amount_remaining!==0||!Number.isSafeInteger(invoice.status_transitions?.paid_at)||
    !Number.isSafeInteger(invoice.amount_paid)||invoice.amount_paid<amounts[row.plan]||invoice.amount_paid!==invoice.total||
    invoice.automatic_tax?.status!=='complete'||invoice.automatic_tax.enabled!==true)return false;
  const lines=complete(invoice.lines),line=lines[0],detail=line?.parent?.subscription_item_details;
  return lines.length===1&&detail?.proration===false&&ref(detail.subscription_item)===item.id&&
    ref(line.pricing?.price_details?.price)===item.price.id&&line.quantity===1&&line.amount===amounts[row.plan]&&
    line.period?.start===item.current_period_start&&line.period?.end===item.current_period_end;
}
async function captured(stripe,invoice){
  const payments=complete(await stripe.invoicePayments.list({invoice:invoice.id,limit:100}));
  // This product has a single automatic payment. Split allocations require review.
  const paid=payments.filter(p=>p.status==='paid');
  if(paid.length!==1)return false;
  const payment=paid[0],pi=ref(payment.payment?.payment_intent);
  if(payment.livemode!==true||payment.currency!=='usd'||ref(payment.invoice)!==invoice.id||
    payment.amount_paid!==invoice.amount_paid||payment.payment?.type!=='payment_intent'||!/^pi_[a-zA-Z0-9]+$/.test(pi))return false;
  const charges=complete(await stripe.charges.list({payment_intent:pi,limit:100}));
  const successful=charges.filter(x=>x.status==='succeeded'&&x.paid===true&&x.captured===true);
  if(successful.length!==1)return false;
  const ch=successful[0];
  if(ch.livemode!==true||!/^ch_[a-zA-Z0-9]+$/.test(ch.id)||ch.currency!=='usd'||
    ref(ch.customer)!==ref(invoice.customer)||ref(ch.payment_intent)!==pi||ch.amount_captured!==payment.amount_paid||
    !Number.isSafeInteger(ch.amount_refunded)||ch.amount_refunded<0||ch.amount_refunded>=ch.amount_captured||ch.refunded===true)return false;
  const query={charge:ch.id,limit:100};
  const [ds,ws]=await Promise.all([stripe.disputes.list(query),stripe.radar.earlyFraudWarnings.list(query)]);
  const disputes=complete(ds),warnings=complete(ws);
  ensure([...disputes,...warnings].every(x=>x.livemode===true&&ref(x.charge)===ch.id));
  return !(ch.disputed&&disputes.length===0)&&disputes.every(x=>['won','warning_closed'].includes(x.status))&&
    warnings.every(x=>x.actionable===false);
}
async function resolveRow(stripe,db,event){
  const obj=event.data.object;
  if(event.type.startsWith('checkout.session.')){
    return db.find('session_id',obj.id);
  }
  if(event.type.startsWith('invoice.')||event.type.startsWith('customer.subscription.')){
    const id=event.type.startsWith('invoice.')?invoiceSub(obj):obj.id;
    if(!id)return null;
    ensure(/^sub_[a-zA-Z0-9]+$/.test(id));
    const existing=await db.find('subscription_id',id);
    if(existing)return existing;
    const sub=await stripe.subscriptions.retrieve(id);
    live(sub,id);
    if(!sub.metadata?.mr_attempt)return null;
    const row=await db.find('attempt',sub.metadata.mr_attempt);
    if(row)ensure(!row.subscription_id||row.subscription_id===id);
    return row;
  }
  // A previous term's refund triggers reconciliation of the CURRENT term only.
  const chargeId=event.type==='charge.refunded'?obj.id:ref(obj.charge);
  if(!chargeId)return null;
  const charge=await stripe.charges.retrieve(chargeId);
  live(charge,chargeId);
  const customer=ref(charge.customer);
  return customer?db.find('customer_id',customer):null;
}
// Stripe Checkout creates a recurring subscription. Install a provider-side
// stop immediately, before granting paid access. Keep an earlier cancellation.
export function anniversary(start){
  ensure(Number.isSafeInteger(start)&&start>0);
  const d=new Date(start*1000),month=d.getUTCMonth();
  d.setUTCFullYear(d.getUTCFullYear()+1);
  if(d.getUTCMonth()!==month)d.setUTCDate(0);
  return d.getTime()/1000;
}
async function limitTerm(stripe,sub,event,now){
  const cutoff=anniversary(sub.start_date);
  ensure(sub.start_date<=now&&Number.isSafeInteger(cutoff));
  if(sub.cancel_at_period_end||Number.isSafeInteger(sub.cancel_at)&&sub.cancel_at<=cutoff)return cutoff;
  // Past the deadline an unexpected live subscription needs operator review.
  ensure(cutoff>now);
  const changed=await stripe.subscriptions.update(sub.id,{cancel_at:cutoff,proration_behavior:'none'},
    {idempotencyKey:'mr-term-'+sub.id+'-'+event.id});
  live(changed,sub.id);
  ensure(changed.cancel_at===cutoff&&ref(changed.customer)===ref(sub.customer));
  return cutoff;
}
export async function reconcile({stripe,db,c},event){
  if(event.livemode!==true||event.account||!events.has(event.type))return false;
  ensure(/^evt_[a-zA-Z0-9]+$/.test(event.id));
  await account(stripe,c);
  const row=await resolveRow(stripe,db,event);
  if(!row)return false;
  ensure(row.session_id);
  // Read the canonical state after the DB version snapshot. Never trust the
  // event payload for permission, amounts, identity, or ordering.
  const s=await sessionFor(stripe,row,c);
  if(event.type==='checkout.session.expired'){
    if(row.plan!=='founding'||row.subscription_id||s.status!=='expired'||s.payment_status!=='unpaid'||s.subscription)return false;
    return db.release(row);
  }
  if(s.status!=='complete'&&!row.subscription_id)return false;
  const id=ref(s.subscription),customer=ref(s.customer);
  ensure(s.status==='complete'&&/^sub_[a-zA-Z0-9]+$/.test(id)&&/^cus_[a-zA-Z0-9]+$/.test(customer)&&
    (!row.subscription_id||id===row.subscription_id));
  const sub=await stripe.subscriptions.retrieve(id,{expand:['latest_invoice']});
  live(sub,id);
  ensure(ref(sub.customer)===customer);
  const items=complete(sub.items),item=items[0];
  const now=Math.floor(Date.now()/1000);
  const start=item?.current_period_start,end=item?.current_period_end;
  let until=sub.cancel_at?Math.min(sub.cancel_at,end):end;
  if(row.plan==='founding'&&!['canceled','incomplete_expired'].includes(sub.status)){
    ensure(sub.metadata?.mr_attempt===row.attempt&&sub.metadata.mr_plan===row.plan&&
      items.length===1&&item.quantity===1&&priceMatches(item.price,c,row.plan));
    until=Math.min(until,await limitTerm(stripe,sub,event,now));
  }
  const eligible=s.payment_status==='paid'&&s.consent?.terms_of_service==='accepted'&&
    sub.metadata?.mr_attempt===row.attempt&&sub.metadata?.mr_plan===row.plan&&
    sub.status==='active'&&sub.collection_method==='charge_automatically'&&!sub.pause_collection&&!sub.pending_update&&
    items.length===1&&/^si_[a-zA-Z0-9]+$/.test(item.id)&&item.quantity===1&&priceMatches(item.price,c,row.plan)&&
    Number.isSafeInteger(start)&&start<=now&&Number.isSafeInteger(end)&&end-start<=32*86400&&
    Number.isSafeInteger(until)&&until>now&&invoiceMatches(sub.latest_invoice,row,sub,item);
  const active=eligible&&await captured(stripe,sub.latest_invoice);
  const status=active?'active':['canceled','incomplete_expired'].includes(sub.status)?'canceled':
    ['past_due','unpaid'].includes(sub.status)?'past_due':'inactive';
  return db.sync({p_user:row.user_id,p_version:row.version,p_attempt:row.attempt,p_event:event.id,
    p_session:s.id,p_customer:customer,p_subscription:id,p_status:status,
    p_end:active?new Date(until*1000).toISOString():null});
}
