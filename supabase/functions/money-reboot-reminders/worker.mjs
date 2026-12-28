// RFC 8292 VAPID using Web Crypto. Send a zero-byte wake-up only. The app
// worker has a fixed message and destination. No financial content is sent.
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const json = object => b64(enc.encode(JSON.stringify(object)));
const p256 = {name:'ECDSA',namedCurve:'P-256'};
export async function newApplicationKey(){
  const pair = await crypto.subtle.generateKey(p256,true,['sign','verify']);
  return {
    publicKey:b64(await crypto.subtle.exportKey('raw',pair.publicKey)),
    privateKey:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey))
  };
}
export async function wake(endpoint, pair, fetcher=fetch){
  if (typeof endpoint !== 'string' || !/^https:\/\/(?:web\.push\.apple\.com\/|fcm\.googleapis\.com\/(?:fcm\/send\/|wp\/)|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/)[a-zA-Z0-9_:=~-]{12,1700}$/.test(endpoint)
     || new URL(endpoint).href!==endpoint) throw Error('Unsupported push service');
  const key = await crypto.subtle.importKey('jwk',JSON.parse(pair.privateKey),p256,false,['sign']);
  const data=json({typ:'JWT',alg:'ES256'})+'.'+json({
    aud:new URL(endpoint).origin, exp:Math.floor(Date.now()/1000)+3600, sub:'mailto:support@mymoneyreboot.com'
  });
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,enc.encode(data));
  const response=await fetcher(endpoint,{
    method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6500),
    headers:{Authorization:'vapid t='+data+'.'+b64(sig)+', k='+pair.publicKey,
      TTL:'900',Urgency:'normal',Topic:'mr-checkin'},body:new Uint8Array(0)
  });
  await response.body?.cancel();
  return response.ok?'ok':[404,410].includes(response.status)?'gone':'failed';
}
export async function processReminders(req, rpc, fetcher=fetch){
  const deny=()=>new Response(null,{status:403});
  const url=new URL(req.url);
  if(req.method!=='POST'||req.headers.has('origin')||url.search||
     !url.pathname.endsWith('/money-reboot-reminders')||
     req.headers.get('content-type')!=='application/json'||
     !/^[1-9][0-9]?$/.test(req.headers.get('content-length')||''))return deny();
  try {
    const {ticket,setup}=await req.json();
    if(typeof ticket!=='string'||!/^[a-f0-9]{64}$/.test(ticket)||typeof setup!=='boolean')return deny();
    const batch=await rpc('take',{ticket,...(setup?await newApplicationKey():{})});
    if(!Array.isArray(batch?.jobs)||batch.jobs.length>100)return deny();
    let failed=false;
    const queue=[...batch.jobs];
    await Promise.all(Array.from({length:Math.min(queue.length,12)},async()=>{
      while(queue.length){
        const job=queue.shift();
        let status='failed';
        try { status=await wake(job.endpoint,batch,fetcher); } catch { /* no endpoint logging */ }
        if(status==='failed') failed=true;
        await rpc('result',{attempt:job.attempt,status});
      }
    }));
    return new Response(null,{status:failed?503:204});
  } catch {return new Response(null,{status:503});}
}
