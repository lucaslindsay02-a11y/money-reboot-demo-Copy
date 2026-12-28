import { selectSupabaseServerKeys, supabaseAdminHeaders } from '../_shared/supabase_server_keys.mjs';
import { processReminders } from './worker.mjs';
const base = 'https://abgkkvkcslezrmbqxbht.supabase.co';
const keys = selectSupabaseServerKeys((k:string)=>Deno.env.get(k));
async function rpc(op:string,args:object) {
  if(!keys || Deno.env.get('SUPABASE_URL')!==base) throw Error('Unavailable');
  const res=await fetch(base+'/rest/v1/rpc/mr_reminder_worker',{
    method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000),
    headers:{...supabaseAdminHeaders(keys.adminKey),'Content-Type':'application/json'},
    body:JSON.stringify({op,args})
  });
  if(!res.ok)throw Error('Worker unavailable');
  return res.json();
}
Deno.serve((req:Request)=>processReminders(req,rpc));
