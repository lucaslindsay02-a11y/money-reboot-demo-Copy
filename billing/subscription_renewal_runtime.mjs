// Server composition for the Money Reboot isolated Sandbox renewal handler.
// Never fall back to the project's default administrator DB connection.
import {createRenewalSupabaseAdapters} from "./subscription_renewal_auth.mjs";
import {createSandboxRenewalStripeClient} from "./subscription_renewal_stripe.mjs";
import {createRenewalStore} from "./subscription_renewal_store.mjs";
import {createSandboxRenewalHandler} from "./subscription_renewal_http.mjs";
const PROJECT="abgkkvkcslezrmbqxbht";
export const RENEWAL_ORIGIN="https://money-reboot-demo.onrender.com";
const ROLE="money_reboot_renewal_worker";
const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
// Strict project-scoped transaction pooler connection for the dedicated role.
// Password is only passed to the server-side DB factory: never return/log URL.
function workerDbUrl(value){
 if(typeof value!=="string"||value.length>4096)return null;
 try{
  const u=new URL(value);
  if(!["postgres:","postgresql:"].includes(u.protocol)||!/^([a-z0-9-]+\.)+pooler\.supabase\.com$/.test(u.hostname)||u.port!=="6543"||
   u.username!==ROLE+"."+PROJECT||!u.password||u.pathname!=="/postgres"||u.hash||u.search)return null;
  return value;
 }catch{return null;}
}
export function createRenewalRuntime({env,connect,fetchImpl=globalThis.fetch,clock=()=>Math.floor(Date.now()/1000),randomId=()=>crypto.randomUUID()}={}){
 const disabled=()=>createSandboxRenewalHandler({enabled:false,origin:RENEWAL_ORIGIN});
 if(typeof document!=="undefined"||typeof env!=="function"||typeof connect!=="function")return disabled();
 try{
  if(env("MONEY_REBOOT_RENEWAL_SANDBOX_ENABLED")!=="true")return disabled();
  const qaUserId=env("MONEY_REBOOT_RENEWAL_SANDBOX_USER_ID"),qaFamilyUserId=env("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID");
  if(!uuid(qaUserId)||qaFamilyUserId!==qaUserId||env("MONEY_REBOOT_TEST_FAMILY_ENABLED")!=="true"||env("MONEY_REBOOT_TEST_FAMILY_WEBHOOK_ENABLED")!=="true"||env("MONEY_REBOOT_TEST_WEBHOOK_ENABLED")!=="true")return disabled();
  const url=env("SUPABASE_URL"),publicKey=env("SUPABASE_ANON_KEY"),adminKey=env("SUPABASE_SERVICE_ROLE_KEY"),key=env("MONEY_REBOOT_STRIPE_TEST_KEY"),dbUrl=workerDbUrl(env("MONEY_REBOOT_RENEWAL_WORKER_DB_URL"));
  if(url!=="https://"+PROJECT+".supabase.co"||!dbUrl||typeof publicKey!=="string"||!publicKey||typeof adminKey!=="string"||!adminKey||publicKey===adminKey||!/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key??""))return disabled();
  const {authenticate,membershipStore}=createRenewalSupabaseAdapters({url,publicKey,adminKey,enabled:true,fetchImpl,clock});
  const provider=createSandboxRenewalStripeClient({key,enabled:true,fetchImpl});
  // connect must be lazy and use the restricted role and TLS. Role/schema
  // proof is required before each privileged call. No DDL or generic SQL route.
  const query=connect(dbUrl);
  if(typeof query!=="function")return disabled();
  const store=createRenewalStore({query,enabled:true});
  return createSandboxRenewalHandler({enabled:true,origin:RENEWAL_ORIGIN,qaUserId,authenticate,provider,membershipStore,store,clock,randomId});
 }catch{return disabled();}
}
