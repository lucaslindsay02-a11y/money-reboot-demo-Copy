// The static host must serve only this explicit list. Keep test pages, server
// functions, migrations, docs, private data and repository metadata out of dist.
import { readFile, writeFile, copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_FILES = Object.freeze([
  "tour.css", "tour.js", "beta-assets/access.css", "beta-assets/access.js",
  "beta.html", "beta-assets/customer.mjs", "beta-assets/start.mjs", "beta-assets/overview.mjs", "beta-assets/expense.mjs", "beta-assets/checking.mjs", "beta-assets/customer.css", "beta-assets/supabase-2.117.1.js", "beta-assets/LICENSE.txt", "activate.html", "beta-assets/activate.mjs",
  "waitlist.html", "waitlist.js", "waitlist-link.js", "index.html", "budget-totals.js", "welcome.html", "payday-checklist.html", "preview-privacy.html",
  "auth-confirm.html", "auth-confirm.css", "auth-confirm.mjs",
  "family-learning.html", "academy-first-year.html", "academy-independence.html",
  "robots.txt", "sitemap.xml",
  "accent-picker.css", "account-utility.css", "auth.css", "clarity.css",
  "enhancements.css", "essentials.css", "monthly-review.css", "navigation.css",
  "paycheck.css", "plus-offer.css", "polish.css", "pro.css",
  "academy-assessments.js", "academy-curriculum.js", "academy-projects.js",
  "accent-picker.js", "account-privacy.js", "auth.js", "clarity.js",
  "enhancements.js", "essentials.js", "monthly-review.js", "navigation.js",
  "paycheck.js", "plus-membership.js", "preview-entry.js", "pro.js",
  "brand/emerald-cover.webp", "brand/money-reboot-logo.webp", "brand/social-preview.jpg",
  "academy/progress.mjs", "academy/progress-sync.mjs",
  "academy/parent-workspace.mjs", "academy/supabase-progress-transport.mjs",
  "billing/stripe_beta_ui.css", "billing/stripe_beta_ui.js",
  "billing/subscription_renewal_ui.mjs",
  "cloud/cloud_workspace.css", "cloud/cloud_workspace.mjs", "cloud/supabase_document_store.mjs",
]);

function protect(html,academy=false){
  const gate='<script defer src="beta-assets/access.js"></script>';
  const sdk=academy?'<script defer src="beta-assets/supabase-2.117.1.js"></script>':'';
  const locked=html.replace('<html lang="en"', '<html data-locked lang="en"')
    .replace('</title>', '</title><style>html[data-locked] body>*:not(#beta-access):not(#mr-account-dialog){display:none!important}</style><link rel="stylesheet" href="beta-assets/access.css">'+sdk+gate);
  if(!locked.includes('<html data-locked')||!locked.includes(gate))throw Error("Missing private route guard");
  return locked;
}

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
export async function buildPublicSite(root = projectRoot) {
  const base = resolve(root);
  const target = join(base, "dist");
  // Validate the complete allowlist before creating or replacing any output.
  for (const relative of PUBLIC_FILES) {
    const parts = relative.split("/");
    let file = base;
    for (let i = 0; i < parts.length; i++) {
      file = join(file, parts[i]);
      const entry = await lstat(file);
      if (entry.isSymbolicLink() || (i === parts.length - 1 ? !entry.isFile() : !entry.isDirectory())) {
        throw new Error("Invalid public asset: " + relative);
      }
    }
  }

  const temporary = await mkdtemp(join(base, ".dist-build-"));
  try {
    for (const relative of PUBLIC_FILES) {
      const destination = join(temporary, relative);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(base, relative), destination);
    }
    // The editable shell must never be copied to the public demo route.
    const entry=join(temporary,"beta.html");
    if((await readFile(entry,"utf8")).includes("<!-- CUSTOMER_BETA_SHELL -->")){
      const shell=join(base,"scripts/workspace.template");
      if(!(await lstat(shell)).isFile())throw Error("Invalid workspace template");
      const html=(await readFile(shell,"utf8"))
        .replace('<html lang="en">','<html lang="en" data-customer-beta><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">')
        .replaceAll("moneyreset-v1","mr-customer-demo-v1")
        .replace("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.1/dist/umd/supabase.min.js","beta-assets/supabase-2.117.1.js")
        .replace(/<script type="module" src="billing\/stripe_beta_ui[^"]*"><\/script>/,"")
        .replace("</html>",'<link rel="stylesheet" href="beta-assets/customer.css"><script type="module" src="beta-assets/customer.mjs"></script></html>');
      if(!html.includes("data-customer-beta")||html.includes("stripe_beta_ui.js")||!html.includes("beta-assets/supabase-"))throw Error("Unexpected beta dashboard");
      await writeFile(entry,protect(html));
      for(const file of ["family-learning.html","academy-first-year.html","academy-independence.html"]){
        const path=join(temporary,file);
        const contents=(await readFile(path,"utf8")).replace('href="index.html"','href="beta.html"');
        await writeFile(path,protect(contents,true));
      }
    }
    // A fresh build cannot accidentally retain a stale/deleted public file.
    await rm(target, { recursive: true, force: true });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
  return target;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log("Prepared " + PUBLIC_FILES.length + " public files at " + await buildPublicSite());
}

