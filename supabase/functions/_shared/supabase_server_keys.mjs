// Server only. A malformed configured modern dictionary is not an invitation
// to fall back to the legacy project key. Never put a secret in a user JWT.
const usable=value=>typeof value==="string"&&value.length>0&&!/\s/.test(value);
function select(env,dict,legacy,prefix){
 const raw=env(dict);
 if(raw===undefined||raw===null){
  const value=env(legacy);
  return usable(value)&&!value.startsWith("sb_")?value:null;
 }
 try{
  const values=JSON.parse(raw);
  const value=values&&typeof values==="object"&&!Array.isArray(values)&&Object.hasOwn(values,"default")?values.default:null;
  return usable(value)&&value.startsWith(prefix)&&value.length>prefix.length?value:null;
 }catch{return null;}
}
export function selectSupabaseServerKeys(env){
 if(typeof document!=="undefined"||typeof env!=="function")return null;
 try{
  const publicKey=select(env,"SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY","sb_publishable_");
  const adminKey=select(env,"SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY","sb_secret_");
  return publicKey&&adminKey&&publicKey!==adminKey?Object.freeze({publicKey,adminKey}):null;
 }catch{return null;}
}
export function supabaseAdminHeaders(adminKey){
 if(typeof document!=="undefined"||!usable(adminKey)||(adminKey.startsWith("sb_")&&!adminKey.startsWith("sb_secret_"))||adminKey==="sb_secret_")throw Error("server_key_unavailable");
 return {apikey:adminKey,...(adminKey.startsWith("sb_secret_")?{}:{Authorization:"Bearer "+adminKey})};
}
