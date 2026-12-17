// Staging only. Parameterized database adapter for private SQL functions.
// An actual server DB connection with exact privileges is required; no browser,
// PostgREST schema exposure, or unreviewed service-role grants are assumed.
const fail=code=>Object.assign(Error(code),{code});
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const stamp=x=>{if(!Number.isSafeInteger(x)||x<=0)throw fail("renewal_store_unavailable");return new Date(x*1000).toISOString();};
const keys=k=>{if(!uuid(k?.quoteId)||!uuid(k?.userId)||!uuid(k?.sessionId))throw fail("renewal_store_unavailable");return [k.quoteId,k.userId,k.sessionId];};
// query(text, values) must use bound parameters and return {rows:[{value}]}.
export function createRenewalStore({query,enabled=false}={}){
 if(!enabled||typeof document!=="undefined"||typeof query!=="function")throw fail("renewal_store_unavailable");
 const one=async(sql,values)=>{
  try{const result=await query(sql,values);if(!Array.isArray(result?.rows)||result.rows.length!==1||!Object.hasOwn(result.rows[0],"value"))throw Error();return result.rows[0].value;}
  catch{throw fail("renewal_store_unavailable");}
 };
 return Object.freeze({
  async saveQuote(record){
   const k=keys({quoteId:record?.quoteId,userId:record?.ownerId,sessionId:record?.sessionId}),p=record?.proposal;
   return await one("select money_reboot_private.store_renewal_quote($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamptz,$7::timestamptz,$8::jsonb) as value",[...k,p.subscriptionId,p.invoiceId,stamp(p.effectiveAt),stamp(record.quote.expiresAt),JSON.stringify(record)])===true;
  },
  async loadQuote(key){
   const value=await one("select money_reboot_private.load_renewal_quote($1::uuid,$2::uuid,$3::uuid) as value",keys(key));
   if(value===null)return null;
   if(typeof value!=="object"||value.quoteId!==key.quoteId||value.ownerId!==key.userId||value.sessionId!==key.sessionId)throw fail("renewal_store_unavailable");
   return value;
  },
  async readReceipt({userId,sessionId,subscriptionId,effectiveAt}){
   if(!uuid(userId)||!uuid(sessionId)||typeof subscriptionId!=="string"||!/^sub_[A-Za-z0-9_]+$/.test(subscriptionId))throw fail("renewal_store_unavailable");
   const value=await one("select money_reboot_private.read_renewal_claim_receipt($1::uuid,$2::uuid,$3::text,$4::timestamptz) as value",[userId,sessionId,subscriptionId,stamp(effectiveAt)]);
   if(value?.eligible===false)return {eligible:false};
   if(value?.eligible!==true||!Object.hasOwn(value,"claim")||value.claim!==null&&(typeof value.claim!=="object"||value.claim?.record?.ownerId!==userId||value.claim.record?.proposal?.subscriptionId!==subscriptionId))throw fail("renewal_store_unavailable");
   return value;
  },
  async completePrior({userId,sessionId,subscriptionId,proof}){
   if(!uuid(userId)||!uuid(sessionId)||!uuid(proof?.quoteId)||!/^sub_[A-Za-z0-9_]+$/.test(subscriptionId)||!/^sub_sched_[A-Za-z0-9_]+$/.test(proof?.scheduleId)||!/^in_[A-Za-z0-9_]+$/.test(proof?.invoiceId))throw fail("renewal_store_unavailable");
   return await one("select money_reboot_private.complete_renewal_claim($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::timestamptz,$8::timestamptz,$9::timestamptz) as value",[proof.quoteId,userId,sessionId,subscriptionId,proof.scheduleId,proof.invoiceId,stamp(proof.periodStart),stamp(proof.periodEnd),stamp(proof.terminalAt)])===true;
  },
  async reserve({key,intent,expiresAt}){
   return await one("select money_reboot_private.reserve_renewal_claim($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::timestamptz,$7::timestamptz,$8::jsonb) as value",[...keys(key),intent.subscriptionId,intent.expectedInvoiceId,stamp(intent.effectiveAt),stamp(expiresAt),JSON.stringify(intent)])===true;
  },
  async beginCreate(key){return await one("select money_reboot_private.begin_renewal_provider_call($1::uuid,$2::uuid,$3::uuid) as value",keys(key))===true;},
  async recordCreated(key,schedule){return await one("select money_reboot_private.record_renewal_schedule_created($1::uuid,$2::uuid,$3::uuid,$4::text) as value",[...keys(key),schedule])===true;},
  async beginUpdate(key,schedule){return await one("select money_reboot_private.begin_renewal_schedule_update($1::uuid,$2::uuid,$3::uuid,$4::text) as value",[...keys(key),schedule])===true;},
  async finish(key,schedule,verified){return await one("select money_reboot_private.finish_renewal_provider_call($1::uuid,$2::uuid,$3::uuid,$4::text,$5::boolean) as value",[...keys(key),schedule,verified===true])===true;},
  async hold(key,schedule){return await one("select money_reboot_private.finish_renewal_provider_call($1::uuid,$2::uuid,$3::uuid,$4::text,$5::boolean) as value",[...keys(key),schedule??null,false])===true;}
 });
}
