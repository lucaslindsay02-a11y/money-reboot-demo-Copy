/**
 * Fictional-data cloud workspace beta, scoped to exactly one account.
 * The server is still the authorization boundary: RLS and owner/revision
 * predicates apply to every operation. A verified token is pinned to each
 * request, never replaced by the SDK's current session on account changes.
 */
const LIST_FIELDS = ["tx","goal","debt","sub","assets","bills","paycheckPlans"];
const OBJECT_FIELDS = ["budget","billPaid","review"];
const MAX_BYTES = 1024 * 1024;

function validateDocument(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Financial document must be an object.");
  }
  for (const field of LIST_FIELDS) {
    if (!Array.isArray(payload[field])) throw new TypeError("Missing document list: "+field);
  }
  for (const field of OBJECT_FIELDS) {
    const value=payload[field];
    if (!value || typeof value!=="object" || Array.isArray(value)) throw new TypeError("Missing document object: "+field);
  }
  const json=JSON.stringify(payload);
  if(typeof json!=="string")throw new TypeError("Document could not be serialized.");
  if(new TextEncoder().encode(json).byteLength>MAX_BYTES)throw new RangeError("Document exceeds the safe 1 MB limit. Export it before continuing.");
  return JSON.parse(json);
}
const validRevision=value=>Number.isSafeInteger(value)&&value>=1;
const validCreation=value=>typeof value==="string"&&value.length<=64&&Number.isFinite(Date.parse(value));

export function createCloudDocumentStore(supabase, expectedOwner) {
  if(!supabase?.auth?.getSession||!supabase?.auth?.getUser||typeof supabase?.from!=="function"||
     typeof expectedOwner!=="string"||!expectedOwner)throw new TypeError("A verified account and authenticated Supabase client are required.");
  let revision=null, createdAt=null, initialized=false, disposed=false, running=false;
  function assertActive(){if(disposed)throw new Error("Account changed. Reopen the cloud workspace.");}
  async function session() {
    assertActive();
    const response=await supabase.auth.getSession();
    assertActive();
    const stored=response.data?.session;
    if(response.error||!stored?.access_token||!stored.user?.id)throw new Error("Sign in before accessing cloud financial information.");
    if(stored.user.id!==expectedOwner)throw new Error("Account changed. Reopen the cloud workspace.");
    const verified=await supabase.auth.getUser(stored.access_token);
    assertActive();
    if(verified.error||verified.data?.user?.id!==expectedOwner||verified.data?.user?.is_anonymous===true)throw new Error("Account changed or could not be verified.");
    const fresh=await supabase.auth.getSession();
    assertActive();
    if(fresh.error||fresh.data?.session?.user?.id!==expectedOwner||
       fresh.data?.session?.access_token!==stored.access_token)throw new Error("Account changed or session refreshed. Retry after verification.");
    return stored.access_token;
  }
  // Supabase JS 2.117.1 preserves an explicit Authorization header on its
  // PostgREST builder. Never silently fall back to the ambient session.
  function bind(query,token){
    assertActive();
    if(typeof query?.setHeader!=="function")throw new Error("Account-bound cloud requests are unavailable.");
    return query.setHeader("Authorization","Bearer "+token);
  }
  async function exclusive(operation){
    assertActive();
    if(running)throw new Error("A cloud operation is already in progress.");
    running=true;
    try{return await operation();}finally{running=false;}
  }
  function validateRow(row){
    if(row?.user_id!==expectedOwner||!validRevision(row.revision)||!validCreation(row.created_at))throw new Error("Invalid or inconsistent account-owned document response.");
  }
  function load(){return exclusive(async()=>{
    const token=await session();
    const query=supabase.from("money_reboot_documents").select("user_id,payload,revision,created_at,updated_at").eq("user_id",expectedOwner);
    const response=await bind(query,token).maybeSingle();
    await session();
    if(response.error)throw new Error("Could not load cloud data.");
    if(response.data)validateRow(response.data);
    const document=response.data?validateDocument(response.data.payload):null;
    initialized=true;revision=response.data?.revision??null;createdAt=response.data?.created_at??null;
    return {document,revision,updatedAt:response.data?.updated_at??null};
  });}

  function save(payload){return exclusive(async()=>{
    if(!initialized)throw new Error("Load this user's data before saving. Automatic browser import is disabled.");
    const sanitized=validateDocument(payload);
    const token=await session();
    const previous=revision, previousCreation=createdAt;
    const query=previous===null?
      supabase.from("money_reboot_documents").insert({user_id:expectedOwner,payload:sanitized}).select("user_id,revision,created_at"):
      supabase.from("money_reboot_documents").update({payload:sanitized}).eq("user_id",expectedOwner).eq("revision",previous).eq("created_at",previousCreation).select("user_id,revision,created_at");
    const response=await bind(query,token)[previous===null?"single":"maybeSingle"]();
    await session();
    if(response.error||!response.data)throw new Error("Cloud save failed or another session changed this data. Reload and reconcile before retrying.");
    validateRow(response.data);
    if(response.data.revision!==(previous===null?1:previous+1)||
       (previous!==null&&response.data.created_at!==previousCreation))throw new Error("Cloud save response did not match the expected document version. Reload before retrying.");
    revision=response.data.revision;createdAt=response.data.created_at;
    return {revision};
  });}

  function removeDocument(){return exclusive(async()=>{
    if(!initialized)throw new Error("Load this user's data before deleting a document.");
    if(!validRevision(revision)||!validCreation(createdAt))throw new Error("No saved document is loaded for deletion.");
    const token=await session();
    const query=supabase.from("money_reboot_documents").delete().eq("user_id",expectedOwner).eq("revision",revision).eq("created_at",createdAt).select("user_id,revision,created_at");
    const response=await bind(query,token).maybeSingle();
    await session();
    if(response.error||!response.data)throw new Error("Cloud delete failed or another session changed this data. Reload before deleting.");
    validateRow(response.data);
    if(response.data.revision!==revision||response.data.created_at!==createdAt)throw new Error("Deletion did not match the expected document version. Reload before retrying.");
    revision=null;createdAt=null;
    return {removed:true};
  });}
  function dispose(){disposed=true;revision=null;createdAt=null;initialized=false;}
  return Object.freeze({load,save,removeDocument,dispose,getRevision:()=>revision});
}
export function emptyCloudDocument(){
  return {tx:[],budget:{},goal:[],debt:[],sub:[],assets:[],bills:[],billPaid:{},review:{},paycheckPlans:[]};
}
