import {ensure} from './checkout.mjs';
const project='https://abgkkvkcslezrmbqxbht.supabase.co';
const table='/rest/v1/money_reboot_live_checkout';
export function database(env,request=fetch){
  ensure(env('SUPABASE_URL')===project);
  function key(name,legacy,prefix){
    const json=env(name);
    if(json===undefined)return env(legacy);
    const value=JSON.parse(json).default;
    ensure(value?.startsWith(prefix));
    return value;
  }
  const anon=key('SUPABASE_PUBLISHABLE_KEYS','SUPABASE_ANON_KEY','sb_publishable_');
  const admin=key('SUPABASE_SECRET_KEYS','SUPABASE_SERVICE_ROLE_KEY','sb_secret_');
  ensure(anon&&admin);
  async function call(path,body,authorization,method=body?'POST':'GET'){
    const headers={'Content-Type':'application/json',apikey:authorization?anon:admin};
    if(authorization)headers.Authorization=authorization;
    else if(!admin.startsWith('sb_secret_'))headers.Authorization='Bearer '+admin;
    if(method==='PATCH')headers.Prefer='return=representation';
    const res=await request(project+path,{headers,method,body:body?JSON.stringify(body):undefined,
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8500)});
    ensure(res.ok);
    return res.json();
  }
  async function find(column,id){
    ensure(['user_id','session_id','subscription_id','customer_id','attempt'].includes(column)&&/^[a-zA-Z0-9_-]+$/.test(id));
    const rows=await call(table+'?'+column+'=eq.'+encodeURIComponent(id)+'&limit=2');
    ensure(Array.isArray(rows)&&rows.length<=1);
    return rows[0]??null;
  }
  return {
    async hasRoom(){
      const headers={apikey:admin,Prefer:'count=exact',...(admin.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+admin})};
      const res=await request(project+'/rest/v1/money_reboot_founding_slots?select=slot&limit=1',{
        method:'HEAD',headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(3500)
      });
      const range=res.headers.get('content-range')||'';
      // All outstanding holds and permanent claims count. Never fetch identities.
      return res.ok && /^(?:\*|0-0)\/(0|[1-9]\d?)$/.test(range);
    },
    consume:ticket=>call('/rest/v1/rpc/money_reboot_consume_key_check',{p_ticket:ticket}),
    async catalog(){
      const rows=await call('/rest/v1/money_reboot_live_catalog?limit=2');
      ensure(Array.isArray(rows)&&rows.length===1);
      const r=rows[0];
      return {account:r.account_id,portal:r.portal_id,endpoint:r.endpoint_id,
        basic:{product:r.basic_product,price:r.basic_price},plus:{product:r.plus_product,price:r.plus_price},
        founding:{product:r.founding_product,price:r.founding_price},foundingReady:r.founding_ready===true,
        taxCode:r.tax_code,registration:r.registration_id,taxReviewed:r.tax_reviewed,termsReviewed:r.terms_reviewed};
    },
    find,load:id=>find('user_id',id),
    async authenticate(auth){
      ensure(/^Bearer \S+$/.test(auth));
      const u=await call('/auth/v1/user',null,auth);
      ensure(u.role==='authenticated'&&u.is_anonymous!==true&&u.email_confirmed_at&&
        typeof u.email==='string'&&/^[a-f0-9-]{36}$/i.test(u.id));
      ensure(await call('/rest/v1/rpc/money_reboot_has_current_session',{},auth)===true);
      return u;
    },
    async launch(){
      ensure(await call('/rest/v1/rpc/mr_mark_checkout_open',{})===true);
    },
    async trial(auth){
      return call('/rest/v1/rpc/mr_trial_state',{},auth);
    },
    async blocked(id,auth){
      const [closure,tester,members]=await Promise.all([
        call('/rest/v1/money_reboot_deletion_requests?select=status&user_id=eq.'+id),
        call('/rest/v1/rpc/money_reboot_workspace_access',{private_beta:true},auth),
        call('/rest/v1/money_reboot_memberships?select=billing_mode&user_id=eq.'+id)
      ]);
      ensure(Array.isArray(closure)&&Array.isArray(members));
      return closure.length>0||tester!==null||members.some(m=>m.billing_mode!=='live');
    },
    slots:()=>call('/rest/v1/money_reboot_founding_slots?select=user_id,attempt,held_at,claimed_at&order=held_at.asc&limit=100'),
    release:row=>call('/rest/v1/rpc/mr_release_founder',{p_attempt:row.attempt,p_session:row.session_id}),
    async reserve(id,plan,version){
      const result=await call('/rest/v1/rpc/money_reboot_live_reserve',{p_user:id,p_plan:plan,p_version:version});
      if(!Array.isArray(result))return result;
      ensure(result.length===1);
      return result[0];
    },
    async bind(row,session){
      const rows=await call(table+'?attempt=eq.'+row.attempt+'&version=eq.'+row.version+'&session_id=is.null',
        {session_id:session,version:crypto.randomUUID()},null,'PATCH');
      ensure(rows?.length===1&&rows[0].session_id===session);
    },
    sync:params=>call('/rest/v1/rpc/money_reboot_live_sync',params)
  };
}
