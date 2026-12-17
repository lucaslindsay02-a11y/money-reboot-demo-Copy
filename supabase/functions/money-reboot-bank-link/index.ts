// STAGED QA endpoint. Deploy with verify_jwt=true. No provider or database
// access until an explicit Sandbox-only flag, exact QA owner, separate vault
// key and the private allowlist/grants are all configured. No production flow.
import {createPlaidSandbox} from "../_shared/plaid_sandbox.mjs";
import {createSandboxTokenVault} from "../_shared/bank_token_vault.mjs";
import {createBankLinkStore} from "../_shared/bank_link_store.mjs";
import {createSandboxLinkService} from "../_shared/bank_link_service.mjs";
import {createBankSandboxStore} from "../_shared/bank_sandbox_store.mjs";
import {createSandboxSyncService} from "../_shared/bank_sync_service.mjs";
import {createBankLifecycleStore} from "../_shared/bank_lifecycle_store.mjs";
import {createBankLifecycleService} from "../_shared/bank_lifecycle_service.mjs";
import {createVerifiedSandboxActor,createSandboxLinkHandler} from "../_shared/bank_link_http.mjs";
import {selectSupabaseServerKeys} from "../_shared/supabase_server_keys.mjs";
import {BANK_PROJECT_URL,createBankSandboxRpcClient} from "../_shared/bank_runtime_client.mjs";
const origin="https://money-reboot-demo.onrender.com";
const disabled=createSandboxLinkHandler({origin});
const env=(name:string)=>Deno.env.get(name)||"";
async function configure(){
 if(env("MONEY_REBOOT_BANK_SANDBOX_ENABLED")!=="true")return disabled;
 const project=env("SUPABASE_URL"),keys=selectSupabaseServerKeys(name=>Deno.env.get(name));
 const owner=env("MONEY_REBOOT_TEST_FAMILY_QA_USER_ID");
 const encoded=env("MONEY_REBOOT_BANK_SANDBOX_VAULT_KEY");
 if(project!==BANK_PROJECT_URL||!keys||!/^[A-Za-z0-9_-]{43}$/.test(encoded))return disabled;
 // Only a separately generated 32-byte key, never Plaid secret reuse.
 const bytes=Uint8Array.from(atob(encoded.replace(/-/g,"+").replace(/_/g,"/")+"="),c=>c.charCodeAt(0));
 let vault;try{vault=await createSandboxTokenVault(bytes);}finally{bytes.fill(0);}
 const provider=createPlaidSandbox({clientId:env("MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID"),clientSecret:env("MONEY_REBOOT_PLAID_SANDBOX_SECRET"),enabled:true});
 const verifyRequest=createVerifiedSandboxActor({supabaseUrl:project,publicKey:keys.publicKey,allowedOwner:owner});
 const client=createBankSandboxRpcClient({project,adminKey:keys.adminKey});
 const service=createSandboxLinkService({verifyRequest,store:createBankLinkStore(client),vault,provider,enabled:true});
 const syncService=createSandboxSyncService({verifyRequest,store:createBankSandboxStore(client),vault,provider});
 const lifecycle=createBankLifecycleService({verifyRequest,store:createBankLifecycleStore(client),vault,provider,syncService,enabled:true});
 return createSandboxLinkHandler({origin,service,lifecycle,enabled:true});
}
let handler=disabled;
try{handler=await configure();}catch{/* Fail closed without logging secret/config values. */}
Deno.serve(handler);
