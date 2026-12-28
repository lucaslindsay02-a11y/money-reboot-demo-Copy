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
// A manual ID names a row within one saved account document. It is never
// authorization or a provider transaction identifier. Legacy rows without
// IDs remain readable; assigning IDs is an explicit save/copy/restore step.
const validManualId=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
function manualIds(tx){
  const seen=new Set();
  for(const row of tx){
    if(!row||typeof row!=="object"||Array.isArray(row))throw new TypeError("Invalid manual transaction.");
    if(!Object.hasOwn(row,"manualId"))continue;
    if(!validManualId(row.manualId)||seen.has(row.manualId))throw new TypeError("Invalid or duplicate manual transaction ID.");
    seen.add(row.manualId);
  }
  return seen;
}
export function needsManualTransactionIds(document){
  if(!Array.isArray(document?.tx))throw new TypeError("Transaction list required.");
  const seen=manualIds(document.tx);
  return seen.size!==document.tx.length;
}
export function prepareManualTransactionIds(document,{rekey=false,exclude=[],idFactory=()=>globalThis.crypto.randomUUID()}={}){
  if(typeof rekey!=="boolean"||!Array.isArray(exclude)||typeof idFactory!=="function")throw new TypeError("Invalid manual identity options.");
  const clean=validateDocument(document);
  const used=manualIds(clean.tx);
  for(const id of exclude){if(!validManualId(id))throw new TypeError("Invalid excluded manual ID.");used.add(id);}
  let changed=false;
  clean.tx=clean.tx.map(row=>{
    if(!rekey&&Object.hasOwn(row,"manualId"))return row;
    for(let attempt=0;attempt<8;attempt++){
      const manualId=idFactory();
      if(!validManualId(manualId))throw new Error("Secure transaction identifier unavailable.");
      if(used.has(manualId))continue;
      used.add(manualId);changed=true;return {...row,manualId};
    }
    throw new Error("Could not generate a unique manual transaction ID.");
  });
  // Recheck byte limit after IDs are assigned. Never truncate entries.
  return {document:validateDocument(clean),changed};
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

  function save(payload, permitted=()=>true){return exclusive(async()=>{
    if(!initialized)throw new Error("Load this user's data before saving. Automatic browser import is disabled.");
    const sanitized=validateDocument(payload);
    const token=await session();
    if(!permitted())throw Error("Plan is no longer available.");
    const previous=revision, previousCreation=createdAt;
    const query=previous===null?
      supabase.from("money_reboot_documents").insert({user_id:expectedOwner,payload:sanitized}).select("user_id,revision,created_at"):
      supabase.from("money_reboot_documents").update({payload:sanitized}).eq("user_id",expectedOwner).eq("revision",previous).eq("created_at",previousCreation).select("user_id,revision,created_at");
    const response=await bind(query,token)[previous===null?"single":"maybeSingle"]();
    await session();
    if(response.error||!response.data){
      const error=new Error("Cloud save failed or another session changed this data. Reload and reconcile before retrying.");
      if(!response.error&&previous!==null)error.code="PLAN_CHANGED";
      throw error;
    }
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
  return Object.freeze({load,save,removeDocument,dispose,getRevision:()=>revision,getCreatedAt:()=>createdAt});
}
export function emptyCloudDocument(){
  return {tx:[],budget:{},goal:[],debt:[],sub:[],assets:[],bills:[],billPaid:{},review:{},paycheckPlans:[]};
}
