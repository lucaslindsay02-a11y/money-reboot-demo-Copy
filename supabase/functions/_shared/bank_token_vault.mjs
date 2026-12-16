// Server-only sandbox token encryption. Key material must come from a secret
// manager, never a browser, database row, source code, or logs. AES-GCM binds
// the encrypted token to its exact owner, connection, and sandbox environment.
const fail=code=>Object.assign(new Error(code),{code});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const te=new TextEncoder(),td=new TextDecoder("utf-8",{fatal:true});
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
function decode(s){
 if(typeof s!=="string"||!s||s.length>1024||!/^[A-Za-z0-9_-]+$/.test(s))throw fail("invalid_ciphertext");
 const padded=s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=");
 const bytes=Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
 if(encode(bytes)!==s)throw fail("invalid_ciphertext");
 return bytes;
}
function binding(owner,connection,purpose="access"){
 if(!uuid(owner)||!uuid(connection))throw fail("invalid_binding");
 return te.encode("money-reboot:plaid:sandbox:v1:"+owner.toLowerCase()+":"+connection.toLowerCase()+(purpose==="link"?":link-intent":""));
}
const validToken=t=>typeof t==="string"&&/^access-sandbox-[A-Za-z0-9_-]{1,230}$/.test(t);
const validLink=t=>typeof t==="string"&&/^link-sandbox-[A-Za-z0-9_-]{1,230}$/.test(t);
export async function createSandboxTokenVault(keyBytes){
 if(typeof document!=="undefined"||!(keyBytes instanceof Uint8Array)||keyBytes.length!==32)throw fail("vault_not_configured");
 const key=await crypto.subtle.importKey("raw",keyBytes,"AES-GCM",false,["encrypt","decrypt"]);
 async function sealValue({owner,connection,accessToken},purpose){
  const aad=binding(owner,connection,purpose);
  if(!(purpose==="link"?validLink(accessToken):validToken(accessToken)))throw fail("sandbox_token_required");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const bytes=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,te.encode(accessToken)));
  return {version:1,iv:encode(iv),ciphertext:encode(bytes)};
 }
 async function openValue({owner,connection,sealed},purpose){
  try{
   const aad=binding(owner,connection,purpose);
   if(sealed?.version!==1||Object.keys(sealed).length!==3)throw fail("invalid_ciphertext");
   const iv=decode(sealed.iv),ciphertext=decode(sealed.ciphertext);
   if(iv.length!==12||ciphertext.length<17)throw fail("invalid_ciphertext");
   const plain=td.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv,additionalData:aad,tagLength:128},key,ciphertext));
   if(!(purpose==="link"?validLink(plain):validToken(plain)))throw fail("sandbox_token_required");
   return plain;
  }catch{throw fail("token_unavailable");}
 }
 return Object.freeze({seal:x=>sealValue(x,"access"),open:x=>openValue(x,"access"),sealLink:({owner,connection,linkToken})=>sealValue({owner,connection,accessToken:linkToken},"link"),openLink:x=>openValue(x,"link")});
}

