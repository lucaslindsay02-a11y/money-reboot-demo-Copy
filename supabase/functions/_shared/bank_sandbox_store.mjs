// Server-only adapter to staged, service-role-only storage RPCs. No default
// client, credentials, data access on construction, or automatic retries.
// Pass the trusted Supabase server client; never a browser or public client.
const fail=code=>Object.assign(Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
function binding({owner,session,connectionId}){
 if(!uuid(owner)||!uuid(session)||!uuid(connectionId))throw fail("invalid_storage_binding");
 return {p_owner:owner,p_session:session,p_connection:connectionId};
}
export function createBankSandboxStore(client){
 if(typeof document!=="undefined"||typeof client?.rpc!=="function")throw fail("storage_not_configured");
 async function rpc(name,args){
  let result;
  try{result=await client.rpc(name,args);}catch{throw fail("bank_storage_unavailable");}
  if(result?.error||!result||!Object.hasOwn(result,"data"))throw fail("bank_storage_unavailable");
  return result.data;
 }
 async function readActive(input){
  const data=await rpc("money_reboot_bank_sandbox_read",binding(input));
  if(data===null)return null;
  if(data?.owner!==input.owner||data?.connectionId!==input.connectionId||data?.mode!=="sandbox"||data?.state!=="active"||
     !Number.isSafeInteger(data.revision)||data.revision<1||typeof data.cursor!=="string"||!Array.isArray(data.transactions))throw fail("invalid_storage_response");
  return data;
 }
 async function commitSync(input){
  const args=binding(input);
  const {expectedRevision,expectedCursor,nextCursor,transactions}=input;
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1||typeof expectedCursor!=="string"||typeof nextCursor!=="string"||
     !Array.isArray(transactions)||transactions.length>30000)throw fail("invalid_storage_batch");
  const data=await rpc("money_reboot_bank_sandbox_commit",{...args,p_expected_revision:expectedRevision,p_expected_cursor:expectedCursor,p_next_cursor:nextCursor,p_rows:transactions});
  if(typeof data!=="boolean")throw fail("invalid_storage_response");
  return {committed:data};
 }
 async function isActive(input){const v=await rpc("money_reboot_bank_connection_status",binding(input));if(v!==null&&!["active","disconnecting","review","disconnected"].includes(v))throw fail("invalid_storage_response");return v==="active";}
 return Object.freeze({readActive,commitSync,isActive});
}

