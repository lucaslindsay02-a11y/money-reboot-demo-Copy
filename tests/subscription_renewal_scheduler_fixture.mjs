import {fixture,setup,nowSeconds,start,end,uid,customerId,subscriptionId,quoteId} from "./subscription_renewal_fixture.mjs";
import {confirmStoredRenewalQuote} from "../billing/subscription_renewal_quote.mjs";
import {paidSubscriptionSnapshot} from "../billing/subscription_renewal_scheduler.mjs";
export const scheduleId="sub_sched_fixture";
export const tax={enabled:true,liability:{type:"self"}},invoiceSettings={issuer:{type:"self"}};
const billingMode={type:"flexible",flexible:{proration_discounts:"included"}};
export function scenario(plan="plus",hasFamily=true,target="basic",family=true,legacy=false){
 const c=fixture(plan,hasFamily,target,family,legacy);
 Object.assign(c.subscription,{object:"subscription",currency:"usd",billing_mode:billingMode,billing_cycle_anchor:start,default_payment_method:"pm_fixture",invoice_settings:invoiceSettings,payment_settings:{save_default_payment_method:"off"},
  metadata:{money_reboot_user_id:uid,money_reboot_plan:plan,...(hasFamily?{money_reboot_family_pack:"true"}:{}),source:"fixture"},cancel_at_period_end:false});
 const args=setup(c),p=args.record.proposal,intent=confirmStoredRenewalQuote(args),snapshot=paidSubscriptionSnapshot(c.subscription,p);
 const schedule={object:"subscription_schedule",id:scheduleId,livemode:false,status:"active",subscription:subscriptionId,customer:customerId,end_behavior:"release",billing_mode:billingMode,
  current_phase:{start_date:start,end_date:end},default_settings:{automatic_tax:tax,collection_method:"charge_automatically",billing_cycle_anchor:"automatic",default_payment_method:"pm_fixture",invoice_settings:invoiceSettings,default_source:null,on_behalf_of:null,description:null,transfer_data:null,application_fee_percent:null},
  phases:[{start_date:start,end_date:end,currency:"usd",items:p.currentItems.map(i=>({...i,plan:i.price,tax_rates:[],discounts:[],metadata:{}})),metadata:{},proration_behavior:"create_prorations",add_invoice_items:[],automatic_tax:null,default_tax_rates:[],invoice_settings:null,default_payment_method:null,trial_end:null}]};
 return {...args,intent,snapshot,schedule};
}
export function readback(initial,params,record){
 return {...structuredClone(initial),phases:params.phases.map((p,i)=>{const n=structuredClone(p);delete n.duration;return {...n,currency:"usd",end_date:i?record.nextPeriodEnd:n.end_date,add_invoice_items:[],default_tax_rates:[],items:n.items.map(j=>({...j,plan:j.price,metadata:{},tax_rates:[],discounts:[]}))};})};
}
