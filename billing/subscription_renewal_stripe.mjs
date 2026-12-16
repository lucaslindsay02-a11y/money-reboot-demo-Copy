// Staged server-only Stripe REST adapter; injected fetch makes testing safe.
// Secret is supplied only by the server's secret manager. Never log it or raw
// provider errors (which can contain customer details).
export const RENEWAL_STRIPE_VERSION="2026-11-18.endive";
const fail=code=>Object.assign(Error(code),{code});
const validId=(x,p)=>typeof x==="string"&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const validKey=(x,operation)=>typeof x==="string"&&new RegExp("^money-reboot-renewal-"+operation+"-[0-9a-f-]{36}$","i").test(x);
function form(body){
 const out=new URLSearchParams();
 function put(key,value){
  if(value==null)return;
  if(Array.isArray(value)){value.forEach((v,i)=>put(key+"["+i+"]",v));return;}
  if(typeof value==="object"){for(const [k,v] of Object.entries(value))put(key+"["+k+"]",v);return;}
  if(!["string","number","boolean"].includes(typeof value))throw fail("stripe_invalid_input");
  out.append(key,String(value)); // empty metadata value intentionally clears the key
 }
 for(const [k,v] of Object.entries(body))put(k,v);
 return out;
}
export function createSandboxRenewalStripeClient({key,enabled=false,fetchImpl=globalThis.fetch,timeoutMs=10000}={}){
 if(typeof document!=="undefined"||enabled!==true||typeof key!=="string"||!(/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key))||typeof fetchImpl!=="function"||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>30000)throw fail("stripe_sandbox_disabled");
 const request=async(method,path,body,idem,isList=false)=>{
  const timer=new AbortController(),t=setTimeout(()=>timer.abort(),timeoutMs);
  try{
   const headers={Authorization:"Bearer "+key,"Stripe-Version":RENEWAL_STRIPE_VERSION,Accept:"application/json"};
   if(method==="POST"){headers["Content-Type"]="application/x-www-form-urlencoded";if(idem)headers["Idempotency-Key"]=idem;}
   const res=await fetchImpl("https://api.stripe.com/v1/"+path,{method,headers,body:method==="POST"?form(body):undefined,signal:timer.signal,redirect:"error"});
   if(!res.ok)throw fail("stripe_request_failed");
   const json=await res.json();
   if(!json||typeof json!=="object"||(!isList&&json.livemode!==false)||
    (isList&&(json.object!=="list"||json.has_more!==false||!Array.isArray(json.data)||json.data.some(x=>x?.livemode!==false))))throw fail("stripe_invalid_response");
   return json;
  }catch{throw fail("stripe_request_failed");}finally{clearTimeout(t);}
 };
 const get=(resource,value,prefix)=>{if(!validId(value,prefix))throw fail("stripe_invalid_input");return request("GET",resource+"/"+value);};
 const list=(resource,field,value,prefix,extra={})=>{if(!validId(value,prefix))throw fail("stripe_invalid_input");const query=new URLSearchParams({[field]:value,limit:"100",...extra});return request("GET",resource+"?"+query,undefined,undefined,true);};
 return Object.freeze({
  async preview(params){
   if(!validId(params?.subscription,"sub_")||params.subscription_details?.proration_behavior!=="none")throw fail("stripe_invalid_input");
   return request("POST","invoices/create_preview",params);
  },
  async createFromSubscription(sub,idem){
   if(!validId(sub,"sub_")||!validKey(idem,"create"))throw fail("stripe_invalid_input");
   // Stripe requires this parameter alone when converting an existing sub.
   return request("POST","subscription_schedules",{from_subscription:sub},idem);
  },
  async retrieveSubscription(sub){return get("subscriptions",sub,"sub_");},
  async retrieveInvoice(invoice){return get("invoices",invoice,"in_");},
  async retrievePrice(price){return get("prices",price,"price_");},
  async listSubscriptions(customer){return list("subscriptions","customer",customer,"cus_",{status:"all"});},
  async listInvoicePayments(invoice){return list("invoice_payments","invoice",invoice,"in_");},
  async listCharges(intent){return list("charges","payment_intent",intent,"pi_");},
  async listDisputes(charge){return list("disputes","charge",charge,"ch_");},
  async listWarnings(charge){return list("radar/early_fraud_warnings","charge",charge,"ch_");},
  async retrieveSchedule(schedule){if(!validId(schedule,"sub_sched_"))throw fail("stripe_invalid_input");return request("GET","subscription_schedules/"+schedule);},
  async updateSchedule(schedule,params,idem){
   if(!validId(schedule,"sub_sched_")||!validKey(idem,"update")||params?.end_behavior!=="release"||params?.proration_behavior!=="none"||params?.phases?.length!==2||params.phases[1].proration_behavior!=="none")throw fail("stripe_invalid_input");
   return request("POST","subscription_schedules/"+schedule,params,idem);
  }
 });
}
