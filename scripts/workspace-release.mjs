import {createHash} from 'node:crypto';
import {readFile,lstat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// The editor markup and startup script are delivered only by the subscription
// RPC. Pin the exact payload to the static release before executing any code.
export async function workspace(base){
  const path=join(base,"scripts/workspace.template");
  if(!(await lstat(path)).isFile())throw Error("Invalid workspace template");
  const html=(await readFile(path,"utf8"))
    .replace('<html lang="en">','<html lang="en" data-customer-beta><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">')
    .replaceAll("moneyreset-v1","mr-customer-demo-v1")
    .replace("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.1/dist/umd/supabase.min.js","beta-assets/supabase-2.117.1.js")
    .replace(/<script type="module" src="billing\/stripe_beta_ui[^"]*"><\/script>/,"")
    .replace('<header>','<link rel="stylesheet" href="income-shares.css"><link rel="stylesheet" href="beta-assets/customer.css"><script src="income-shares.js"></script><header>')
    .replace("</html>",'<script type="module" src="beta-assets/customer.mjs?v=allocation1"></script></html>');
  const [head,body]=html.split('<header>');
  const [markup,scripts]=body.split('</main>');
  const auth=scripts.match(/<script src="beta-assets\/supabase-[^"]+"><\/script><script src="auth.js[^"]*"><\/script><script src="account-privacy.js[^"]*"><\/script>/)?.[0];
  if(!head.includes("data-customer-beta")||!auth||!markup.includes('<main>')||html.includes("stripe_beta_ui.js"))throw Error("Unexpected dashboard");
  const source='<header>'+markup+'</main>'+scripts.replace(auth,'').replace('</html>','');
  const digest=createHash('sha256').update(source).digest('hex');
  const entry=head+'<main></main>'+auth+'</html>';
  return {html,entry,digest,source};
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {source,digest}=await workspace(fileURLToPath(new URL("..",import.meta.url)));
  if(process.argv.includes('--sql')){
    if(source.includes('$editor$'))throw Error('Unexpected delimiter');
    console.log(`insert into money_reboot_private.workspace_releases(digest,source)
      values ('${digest}',$editor$${source}$editor$) on conflict (digest) do nothing;`);
  }else console.log(JSON.stringify({digest,source}));
}
