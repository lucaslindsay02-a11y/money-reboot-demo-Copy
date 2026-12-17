// The static host must serve only this explicit list. Keep test pages, server
// functions, migrations, docs, private data and repository metadata out of dist.
import { copyFile, lstat, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PUBLIC_FILES = Object.freeze([
  "index.html", "welcome.html", "payday-checklist.html", "preview-privacy.html",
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

