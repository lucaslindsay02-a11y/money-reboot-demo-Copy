import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildPublicSite, PUBLIC_FILES } from "../scripts/build-public-site.mjs";

async function list(root, prefix = "") {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const output = [];
  for (const entry of entries) {
    const path = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) output.push(...await list(root, path));
    else output.push(path);
  }
  return output.sort();
}

test("release is exact allowlist; rebuild removes stale files", async t => {
  const source = await mkdtemp(join(tmpdir(), "mr-public-build-"));
  t.after(() => rm(source, { recursive: true, force: true }));
  for (const file of PUBLIC_FILES) {
    await mkdir(dirname(join(source, file)), { recursive: true });
    await writeFile(join(source, file), file);
  }
  for (const file of ["docs/private.md", "supabase/functions/test/index.ts", "supabase/templates/confirmation.html", "supabase/templates/recovery.html", "tests/qa.json",
    "bank-link-test.html", "bank-sandbox-qa.html", "billing/subscription_renewal_store.mjs",
    ".env", ".git/config", "scripts/build-public-site.mjs", "dist/stale.html"]) {
    await mkdir(dirname(join(source, file)), { recursive: true });
    await writeFile(join(source, file), "not public");
  }
  const output = await buildPublicSite(source);
  assert.deepEqual(await list(output), [...PUBLIC_FILES].sort());
  for (const file of PUBLIC_FILES) assert.equal(await readFile(join(output, file), "utf8"), file);
  assert.equal(await readFile(join(source, ".env"), "utf8"), "not public");
  // Refuse a symlink before replacing an existing valid release.
  await rm(join(source, "index.html"));
  await symlink(join(source, ".env"), join(source, "index.html"));
  await assert.rejects(buildPublicSite(source), /Invalid public asset/);
  assert.equal(await readFile(join(output, "index.html"), "utf8"), "index.html");
  await rm(join(source, "index.html"));
  await assert.rejects(buildPublicSite(source), /ENOENT/);
  assert.equal(await readFile(join(output, "index.html"), "utf8"), "index.html");
});

