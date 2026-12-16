// STAGING ONLY: HTTP boundary for the future QA endpoint. No Deno.serve or
// credentials here. No live route until private schema/grants and QA approval.
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const deny=()=>Object.assign(Error("sandbox_access_denied"),{code:"sandbox_access_denied"});
function claims(jwt){
 try{
  const part=jwt.split(".")[1];if(!part||part.length>8192||!/^[A-Za-z0-9_-]+$/.test(part))throw deny();
  const value=part.replace(/-/g,"+").replace(/_/g,"/");return JSON.parse(atob(value.padEnd(Math.ceil(value.length/4)*4,"=")));
 }catch{throw deny();}
}
export function createVerifiedSandboxActor({supabaseUrl,publicKey,allowedOwner,fetcher=globalThis.fetch}){
 if(typeof document!=="undefined"||!uuid(allowedOwner)||typeof publicKey!=="string"||!publicKey||typeof fetcher!=="function"||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(supabaseUrl))throw deny();
 return async request=>{
  const bearer=request.headers.get("authorization")||"";
  if(bearer.length>12000||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer))throw deny();
  const headers={apikey:publicKey,Authorization:bearer,"Content-Type":"application/json"};
  async function get(path,method="GET",body){
   const r=await fetcher(supabaseUrl+path,{headers,method,body,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw deny();return r.json();
  }
  try{
   // Auth verifies the exact bearer first; claims below are never trusted
   // without this validation plus the current-session and DB owner guard.
   const u=await get("/auth/v1/user");
   if(u?.id!==allowedOwner||u.role!=="authenticated"||u.is_anonymous!==false||!Number.isFinite(Date.parse(u.email_confirmed_at)))throw deny();
   const c=claims(bearer.slice(7));
   if(c.sub!==u.id||c.role!=="authenticated"||!uuid(c.session_id)||!Number.isSafeInteger(c.exp)||c.exp<=Math.floor(Date.now()/1000))throw deny();
   if(await get("/rest/v1/rpc/money_reboot_has_current_session","POST","{}")!==true)throw deny();
   const rows=await get("/rest/v1/money_reboot_deletion_requests?select=status&user_id=eq."+encodeURIComponent(u.id));
   if(!Array.isArray(rows)||rows.length)throw deny();
   return {owner:u.id,session:c.session_id,sandboxAllowed:true,closing:false};
  }catch{throw deny();}
 };
}
async function boundedBody(request){
 const reader=request.body?.getReader();if(!reader)throw Error("invalid_request");
 let size=0;const chunks=[];try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>512){await reader.cancel();throw Error("invalid_request");}chunks.push(value);}}finally{reader.releaseLock();}
 const all=new Uint8Array(size);let i=0;for(const c of chunks){all.set(c,i);i+=c.length;}
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(all));
}
export function createSandboxLinkHandler({service,lifecycle,origin,enabled=false}){
 if(typeof document!=="undefined"||origin!=="https://money-reboot-demo.onrender.com")throw Error("invalid_origin");
 const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Vary":"Origin","Cache-Control":"no-store","Referrer-Policy":"no-referrer"};
 const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});
 return async request=>{
  if(request.headers.get("origin")!==origin)return json(403,{error:"sandbox_access_denied"});
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
  if(enabled!==true||!service)return json(403,{error:"sandbox_disabled"});
  if(request.method!=="POST")return json(405,{error:"method_not_allowed"});
  if(!/^application\/json(?:\s*;.*)?$/i.test(request.headers.get("content-type")||""))return json(415,{error:"invalid_request"});
  let body;
  try{body=await boundedBody(request);}catch{return json(400,{error:"invalid_request"});}
  if(!body||Array.isArray(body)||typeof body!=="object")return json(400,{error:"invalid_request"});
  try{
   if(body.action==="resume"&&Object.keys(body).length===1)return json(200,await service.resume(request));
   if(body.action==="start"&&Object.keys(body).length===1)return json(200,await service.start(request));
   if(body.action==="complete"&&Object.keys(body).length===2&&uuid(body.intentId))return json(200,await service.complete(request,body.intentId));
   if(lifecycle){
    const n=Object.keys(body).length;
    if(body.action==="current"&&n===1)return json(200,await lifecycle.current(request));
    if(uuid(body.connectionId)){
     if(body.action==="status"&&n===2)return json(200,await lifecycle.status(request,body.connectionId));
     if(body.action==="sync"&&n===2)return json(200,await lifecycle.sync(request,body.connectionId));
     if(body.action==="list"&&n===4&&Number.isSafeInteger(body.offset)&&(body.revision===null||Number.isSafeInteger(body.revision)))return json(200,await lifecycle.list(request,body.connectionId,body.offset,body.revision));
     if(body.action==="decide"&&n===5&&uuid(body.reviewId)&&uuid(body.version)&&["approved","ignored","unreviewed"].includes(body.decision))return json(200,await lifecycle.decide(request,{connectionId:body.connectionId,reviewId:body.reviewId,version:body.version,decision:body.decision}));
     if(body.action==="disconnect"&&n===3&&body.confirm===true)return json(200,await lifecycle.disconnect(request,body.connectionId));
    }
   }
   return json(400,{error:"invalid_request"});
  }catch(e){
   const known={sandbox_access_denied:403,session_changed:403,unknown_intent:404,link_unavailable:409,link_check_unavailable:503,unknown_connection:404,connection_inactive:409,sync_conflict:409,invalid_page:400,invalid_decision:400};
   const code=Object.hasOwn(known,e?.code)?e.code:"sandbox_unavailable";return json(known[code]||503,{error:code});
  }
 };
}
