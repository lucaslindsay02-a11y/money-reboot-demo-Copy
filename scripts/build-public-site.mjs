import {workspace} from "./workspace-release.mjs";
// The static host must serve only this explicit list. Keep test pages, server
// functions, migrations, docs, private data and repository metadata out of dist.
import { readFile, writeFile, copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_FILES = Object.freeze([
  "bank.html", "beta-assets/bank/entry.mjs", "beta-assets/bank/panel.mjs", "beta-assets/bank/panel.css", "beta-assets/bank/page.mjs", "beta-assets/bank/page.css", "beta-assets/bank/return.mjs",
  "app.webmanifest", "app-worker.js", "beta-assets/pocket.mjs", "beta-assets/pocket.css", "beta-assets/reminders.mjs", "beta-assets/reminders.css",
  "beta-assets/first-plan.mjs", "beta-assets/first-goal.mjs", "beta-assets/purchase-check.mjs", "beta-assets/first-plan.css",
  "brand/app-180.png", "brand/app-192.png", "brand/app-512.png", "brand/maskable-512.png",
  "app.html", "beta-assets/member-billing.mjs", "income-shares.js", "income-shares.css", "tour.css", "tour.js", "beta-assets/access.css", "beta-assets/access.js",
  "beta.html", "beta-assets/customer.mjs", "beta-assets/manual.mjs", "beta-assets/start.mjs", "beta-assets/overview.mjs", "beta-assets/expense.mjs", "beta-assets/checking.mjs", "beta-assets/customer.css", "beta-assets/supabase-2.117.1.js", "beta-assets/LICENSE.txt", "activate.html", "beta-assets/activate.mjs",
  "waitlist.html", "waitlist.js", "waitlist-link.js", "index.html", "budget-totals.js", "welcome.html", "payday-checklist.html", "preview-privacy.html",
  "trial.html", "trial.mjs", "trial.css", "beta-assets/trial-tools.mjs", "beta-assets/plus-math.mjs", "reboot-ai-core.mjs",
  "beta-assets/coach-view.mjs", "beta-assets/coach.mjs", "beta-assets/coach-language.mjs",
  "beta-assets/coach-scenarios.mjs", "beta-assets/coach-timing.mjs",
  "terms.html", "privacy.html", "legal.css",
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
  const gate='<script defer src="beta-assets/access.js?v=member7"></script>';
  const sdk=academy?'<script defer src="beta-assets/supabase-2.117.1.js"></script>':'';
  const locked=html.replace('<html lang="en"', '<html data-locked lang="en"')
    .replace('</title>', '</title><style>html[data-locked] body>*:not(#beta-access):not(#mr-account-dialog):not(#mr-account-privacy){display:none!important}</style><link rel="stylesheet" href="beta-assets/access.css?v=member4">'+sdk+gate);
  if(!locked.includes('<html data-locked')||!locked.includes(gate))throw Error("Missing private route guard");
  return locked;
}

// Only the member entry is installable. Leave the signed workspace payload unchanged.
function phoneEntry(html) {
  return html.replace('body>*:not(#beta-access)','body>*:not(dialog#pocket-setup):not(#beta-access)')
    .replace('initial-scale=1"', 'initial-scale=1,viewport-fit=cover"')
    .replace('</title>', `</title>
<meta name="theme-color" content="#0a1a12">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Money Reboot">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="manifest" href="/app.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="/brand/app-180.png">
<link rel="icon" type="image/png" href="/brand/app-192.png">
<link rel="stylesheet" href="beta-assets/pocket.css?v=4">
<link rel="stylesheet" href="beta-assets/reminders.css?v=2">
<link rel="stylesheet" href="beta-assets/first-plan.css?v=2">
<script type="module" src="beta-assets/pocket.mjs?v=7"></script>
<script type="module" src="beta-assets/bank/return.mjs"></script>`);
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
      const {entry:signin,digest}=await workspace(base);
      for(const mode of ['beta','app']){
        const page=signin.replace('data-customer-beta','data-customer-beta data-mode="'+mode+'" data-release="'+digest+'"');
        await writeFile(join(temporary,mode+'.html'),mode==='app'?phoneEntry(protect(page)):protect(page));
      }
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

