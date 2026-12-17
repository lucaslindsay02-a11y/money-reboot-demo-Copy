// Operator-only. No SMTP sends. Deliver the single-use link privately to the
// exact approved address. Treat the output file as a password until destroyed.
import {writeFile} from 'node:fs/promises';
import {isAbsolute,resolve} from 'node:path';
import {supabaseAdminHeaders} from '../supabase/functions/_shared/supabase_server_keys.mjs';
const key=process.env.SUPABASE_SECRET_KEY;
const email=process.env.MR_APPROVED_BETA_EMAIL;
const output=process.argv[2];
if(!key||!/^\S+@\S+\.\S+$/.test(email||'')||!output||!isAbsolute(output)||resolve(output).startsWith(resolve('.')+'/'))
 throw Error('Use an approved email, server-side key and a new absolute output path outside the checkout.');
const response=await fetch('https://abgkkvkcslezrmbqxbht.supabase.co/auth/v1/admin/generate_link',{
 method:'POST',headers:{...supabaseAdminHeaders(key),'Content-Type':'application/json'},
 redirect:'error',body:JSON.stringify({type:'invite',email})});
const result=await response.json();
if(!response.ok||result.email!==email||result.verification_type!=='invite'||!/^[a-f0-9]{40,128}$/i.test(result.hashed_token))throw Error('Invite could not be verified.');
await writeFile(output,'https://money-reboot-demo.onrender.com/activate.html#invite='+result.hashed_token+'\n',{flag:'wx',mode:0o600});
console.log('Private invitation saved. No email was sent.');
