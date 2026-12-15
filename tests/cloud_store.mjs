/**
 * Run with: node --test tests/cloud_store.mjs
 * Mock-only tests. They require NO live Supabase account, tokens or services.
 * This does NOT test actual Postgres RLS; run separate tenant tests in staging.
 */
import { strict as assert } from "node:assert";
import test from "node:test";
import {
  createCloudDocumentStore,
  emptyCloudDocument
} from "../cloud/supabase_document_store.mjs";

function createFakeBackend() {
  const rows = new Map();
  const identity = { id: "tenant-a" };
  const client = {
    auth: {
      async getUser() {
        return { data: { user: identity.id ? { id: identity.id } : null }, error: null };
      }
    },
    from(table) {
      assert.equal(table, "money_reboot_documents");
      return {
        mode: "select", payload: null, filters: {},
        select() { return this; },
        insert(payload) { this.mode = "insert"; this.payload = payload; return this; },
        update(payload) { this.mode = "update"; this.payload = payload; return this; },
        delete() { this.mode = "delete"; return this; },
        eq(field, value) { this.filters[field] = value; return this; },
        async run() {
          const userId = this.filters.user_id ?? this.payload?.user_id;
          if (userId !== identity.id) return { data: null, error: { code: "42501" } };
          const existing = rows.get(userId);
          if (this.mode === "select") return { data: existing ?? null, error: null };
          if (this.mode === "insert") {
            if (existing) return { data: null, error: { code: "23505" } };
            rows.set(userId, { ...this.payload, revision: 1, updated_at: "2026-12-13" });
            return { data: { revision: 1 }, error: null };
          }
          if (this.mode === "update") {
            if (!existing || existing.revision !== this.filters.revision)
              return { data: null, error: null };
            const revision = existing.revision + 1;
            rows.set(userId, { ...existing, ...this.payload, revision });
            return { data: { revision }, error: null };
          }
          if (this.mode === "delete") {
            if (!existing || existing.revision !== this.filters.revision)
              return { data: null, error: null };
            rows.delete(userId);
            return { data: { revision: existing.revision }, error: null };
          }
          throw Error("Unsupported mock operation");
        },
        maybeSingle() { return this.run(); },
        single() { return this.run(); },
        then(resolve, reject) { return this.run().then(resolve, reject); }
      };
    }
  };
  return { rows, identity, client };
}

test("documents are private to the authenticated account and have no demo auto-import", async () => {
  const { client, identity, rows } = createFakeBackend();
  const store = createCloudDocumentStore(client);
  const initial = await store.load();
  assert.equal(initial.document, null);
  assert.equal(initial.revision, null);

  const doc = emptyCloudDocument();
  assert.equal((await store.save(doc)).revision, 1);
  assert.equal(rows.get("tenant-a").revision, 1);

  identity.id = "tenant-b";
  await assert.rejects(store.load(), /Account changed/);
  store.resetForSignOut();
  const other = await store.load();
  assert.equal(other.document, null);
  assert.equal(rows.get("tenant-a").revision, 1);
  await store.save(emptyCloudDocument());
  assert.equal(rows.get("tenant-b").revision, 1);

  identity.id = null;
  await assert.rejects(store.load(), /Sign in/);
  await assert.rejects(store.save(emptyCloudDocument()), /Sign in/);
});

test("stale revisions fail rather than overwriting another session", async () => {
  const { client, rows } = createFakeBackend();
  const first = createCloudDocumentStore(client);
  const second = createCloudDocumentStore(client);
  await first.load();
  await first.save(emptyCloudDocument());
  await second.load();
  const updated = emptyCloudDocument();
  updated.tx.push({ name: "Fictional", type: "Expense", date: "2026-12-13", category: "Food", amount: 20 });
  assert.equal((await first.save(updated)).revision, 2);
  await assert.rejects(second.save(emptyCloudDocument()), /another session changed/);
  assert.equal(rows.get("tenant-a").payload.tx.length, 1);
});

test("invalid shapes and oversized uploads are rejected before the database", async () => {
  const { client, rows } = createFakeBackend();
  const store = createCloudDocumentStore(client);
  await store.load();
  await assert.rejects(store.save({ tx: [] }), /Missing document list/);
  const huge = { ...emptyCloudDocument(), review: { oversized: "x".repeat(1_100_000) } };
  await assert.rejects(store.save(huge), /1 MB/);
  assert.equal(rows.size, 0);
});

test("delete only removes the current account's document", async () => {
  const { client, identity, rows } = createFakeBackend();
  const store = createCloudDocumentStore(client);
  await store.load();
  await store.save(emptyCloudDocument());
  identity.id = "tenant-b";
  store.resetForSignOut();
  await store.load();
  await store.save(emptyCloudDocument());
  assert.equal((await store.removeDocument()).removed, true);
  assert.equal(rows.has("tenant-b"), false);
  assert.equal(rows.has("tenant-a"), true);
});

test("delete refuses to erase a newer revision saved by another device", async () => {
  const { client, rows } = createFakeBackend();
  const first = createCloudDocumentStore(client);
  const second = createCloudDocumentStore(client);
  await first.load();
  await first.save(emptyCloudDocument());
  await second.load();
  const changed = emptyCloudDocument();
  changed.tx.push({ name: "Must survive", amount: 12, type: "Expense", category: "Other", date: "2026-12-14" });
  assert.equal((await first.save(changed)).revision, 2);
  await assert.rejects(second.removeDocument(), /another session changed/);
  assert.equal(rows.get("tenant-a").payload.tx[0].name, "Must survive");
  assert.equal(second.getRevision(), 1);
  await second.load();
  assert.equal((await second.removeDocument()).removed, true);
  assert.equal(rows.has("tenant-a"), false);
});

test("deleting a missing record never reports success", async () => {
  const { client, rows } = createFakeBackend();
  const first = createCloudDocumentStore(client);
  const second = createCloudDocumentStore(client);
  await first.load();
  await assert.rejects(first.removeDocument(), /No saved document/);
  await first.save(emptyCloudDocument());
  await second.load();
  await first.removeDocument();
  assert.equal(rows.size, 0);
  await assert.rejects(second.removeDocument(), /another session changed/);
  assert.equal(second.getRevision(), 1);
});


test("account switch during cloud read cannot return previous user's plan",async()=>{
  const {client,rows,identity}=createFakeBackend();
  rows.set("tenant-a",{payload:emptyCloudDocument(),revision:3,updated_at:"2026-12-15"});
  const from=client.from.bind(client);
  client.from=(table)=>{
    const query=from(table);
    const original=query.maybeSingle.bind(query);
    query.maybeSingle=async()=>{
      const response=await original(); // read completes for account A
      identity.id="tenant-b";           // then the user switches accounts
      return response;
    };
    return query;
  };
  const store=createCloudDocumentStore(client);
  await assert.rejects(store.load(),/Account changed during cloud load/);
  assert.equal(store.getRevision(),null);
  assert.equal(rows.has("tenant-a"),true);
});

test("account switch while saving never acknowledges an old account's write",async()=>{
  const {client,rows,identity}=createFakeBackend();
  const store=createCloudDocumentStore(client);
  await store.load();
  const from=client.from.bind(client);
  client.from=(table)=>{
    const query=from(table);
    const original=query.single.bind(query);
    query.single=async()=>{
      const response=await original(); // prior account writes successfully
      identity.id="tenant-b";
      return response;
    };
    return query;
  };
  await assert.rejects(store.save(emptyCloudDocument()),/Account changed during cloud save/);
  assert.equal(store.getRevision(),null);
  assert.equal(rows.get("tenant-a").revision,1);
  // The client does not reassign account A's revision to account B.
  await assert.rejects(store.load(),/Account changed/);
});
