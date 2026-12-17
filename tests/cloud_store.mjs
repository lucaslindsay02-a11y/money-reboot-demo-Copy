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
  const requests=[]; let clock=0;
  const client = {
    auth: {
      async getSession() {
        return {data:{session:identity.id?{user:{id:identity.id},access_token:"token:"+identity.id}:null},error:null};
      },
      async getUser(token) {
        const id=token?.startsWith("token:")?token.slice(6):null;
        return {data:{user:id?{id,is_anonymous:false}:null},error:null};
      }
    },
    from(table) {
      assert.equal(table, "money_reboot_documents");
      return {
        mode: "select", payload: null, filters: {}, authHeader:null,
        setHeader(name,value) { assert.equal(name,"Authorization"); this.authHeader=value; return this; },
        select() { return this; },
        insert(payload) { this.mode = "insert"; this.payload = payload; return this; },
        update(payload) { this.mode = "update"; this.payload = payload; return this; },
        delete() { this.mode = "delete"; return this; },
        eq(field, value) { this.filters[field] = value; return this; },
        async run() {
          const userId = this.filters.user_id ?? this.payload?.user_id;
          requests.push({userId,authHeader:this.authHeader,mode:this.mode});
          if (this.authHeader!=="Bearer token:"+userId) return { data: null, error: { code: "42501" } };
          const existing = rows.get(userId);
          if (this.mode === "select") return { data: existing ?? null, error: null };
          if (this.mode === "insert") {
            if (existing) return { data: null, error: { code: "23505" } };
            const created_at=new Date(Date.UTC(2026,11,15,0,0,clock++)).toISOString();
            rows.set(userId, { ...this.payload, revision: 1, created_at,updated_at:created_at });
            return { data: {user_id:userId,revision:1,created_at}, error:null };
          }
          if (this.mode === "update") {
            if (!existing || existing.revision !== this.filters.revision || existing.created_at!==this.filters.created_at)
              return { data: null, error: null };
            const revision = existing.revision + 1;
            rows.set(userId, { ...existing, ...this.payload, revision });
            return { data: {user_id:userId,revision,created_at:existing.created_at}, error:null };
          }
          if (this.mode === "delete") {
            if (!existing || existing.revision !== this.filters.revision || existing.created_at!==this.filters.created_at)
              return { data: null, error: null };
            rows.delete(userId);
            return { data: {user_id:userId,revision:existing.revision,created_at:existing.created_at},error:null };
          }
          throw Error("Unsupported mock operation");
        },
        maybeSingle() { return this.run(); },
        single() { return this.run(); },
        then(resolve, reject) { return this.run().then(resolve, reject); }
      };
    }
  };
  return { rows, identity, client,requests };
}

test("documents are private to the authenticated account and have no demo auto-import", async () => {
  const { client, identity, rows } = createFakeBackend();
  const store = createCloudDocumentStore(client,"tenant-a");
  const initial = await store.load();
  assert.equal(initial.document, null);
  assert.equal(initial.revision, null);

  const doc = emptyCloudDocument();
  assert.equal((await store.save(doc)).revision, 1);
  assert.equal(rows.get("tenant-a").revision, 1);

  identity.id = "tenant-b";
  await assert.rejects(store.load(), /Account changed/);
  store.dispose();
  await assert.rejects(store.load(),/Account changed/);
  const otherStore=createCloudDocumentStore(client,"tenant-b");
  const other = await otherStore.load();
  assert.equal(other.document, null);
  assert.equal(rows.get("tenant-a").revision, 1);
  await otherStore.save(emptyCloudDocument());
  assert.equal(rows.get("tenant-b").revision, 1);

  identity.id = null;
  await assert.rejects(otherStore.load(), /Sign in/);
  await assert.rejects(otherStore.save(emptyCloudDocument()), /Sign in/);
});

test("stale revisions fail rather than overwriting another session", async () => {
  const { client, rows } = createFakeBackend();
  const first = createCloudDocumentStore(client,"tenant-a");
  const second = createCloudDocumentStore(client,"tenant-a");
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
  const store = createCloudDocumentStore(client,"tenant-a");
  await store.load();
  await assert.rejects(store.save({ tx: [] }), /Missing document list/);
  const huge = { ...emptyCloudDocument(), review: { oversized: "x".repeat(1_100_000) } };
  await assert.rejects(store.save(huge), /1 MB/);
  assert.equal(rows.size, 0);
});

test("delete only removes the current account's document", async () => {
  const { client, identity, rows } = createFakeBackend();
  const store = createCloudDocumentStore(client,"tenant-a");
  await store.load();
  await store.save(emptyCloudDocument());
  identity.id = "tenant-b";
  store.dispose();
  const otherStore=createCloudDocumentStore(client,"tenant-b");
  await otherStore.load();
  await otherStore.save(emptyCloudDocument());
  assert.equal((await otherStore.removeDocument()).removed, true);
  assert.equal(rows.has("tenant-b"), false);
  assert.equal(rows.has("tenant-a"), true);
});

test("delete refuses to erase a newer revision saved by another device", async () => {
  const { client, rows } = createFakeBackend();
  const first = createCloudDocumentStore(client,"tenant-a");
  const second = createCloudDocumentStore(client,"tenant-a");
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
  const first = createCloudDocumentStore(client,"tenant-a");
  const second = createCloudDocumentStore(client,"tenant-a");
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
  rows.set("tenant-a",{user_id:"tenant-a",payload:emptyCloudDocument(),revision:3,created_at:"2026-12-15T00:00:00Z",updated_at:"2026-12-15T00:00:00Z"});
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
  const store=createCloudDocumentStore(client,"tenant-a");
  await assert.rejects(store.load(),/Account changed/);
  assert.equal(store.getRevision(),null);
  assert.equal(rows.has("tenant-a"),true);
});

test("account switch while saving never acknowledges an old account's write",async()=>{
  const {client,rows,identity}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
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
  await assert.rejects(store.save(emptyCloudDocument()),/Account changed/);
  assert.equal(store.getRevision(),null);
  assert.equal(rows.get("tenant-a").revision,1);
  // The client does not reassign account A's revision to account B.
  await assert.rejects(store.load(),/Account changed/);
});

test("initial load refuses a silently changed account before dispatch",async()=>{
  const {client,identity,requests}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
  identity.id="tenant-b";
  await assert.rejects(store.load(),/Account changed/);
  assert.equal(requests.length,0);
});

test("token verification and session refresh must match the expected account",async()=>{
  const {client,identity,requests}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
  client.auth.getUser=async()=>({data:{user:{id:"tenant-b",is_anonymous:false}},error:null});
  await assert.rejects(store.load(),/Account changed/);
  assert.equal(requests.length,0);
  client.auth.getUser=async()=>{
    identity.id="tenant-b";
    return {data:{user:{id:"tenant-a",is_anonymous:false}},error:null};
  };
  await assert.rejects(store.load(),/Account changed/);
  assert.equal(requests.length,0);
});

test("a pinned Authorization header, not the ambient session, selects the request owner",async()=>{
  const {client,identity,requests,rows}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
  await store.load();
  const from=client.from.bind(client);
  client.from=table=>{
    const builder=from(table);
    const single=builder.single.bind(builder);
    builder.single=async()=>{identity.id="tenant-b";return single();};
    return builder;
  };
  await assert.rejects(store.save(emptyCloudDocument()),/Account changed/);
  assert.equal(requests.at(-1).authHeader,"Bearer token:tenant-a");
  assert.equal(rows.has("tenant-b"),false);
  assert.equal(store.getRevision(),null);
});

test("disposed pending request cannot become active again after same-account relogin",async()=>{
  const {client,rows}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
  await store.load();
  const from=client.from.bind(client);
  let release,entered;
  const pending=new Promise(r=>release=r), begin=new Promise(r=>entered=r);
  client.from=table=>{
    const builder=from(table),single=builder.single.bind(builder);
    builder.single=async()=>{const result=await single();entered();await pending;return result;};
    return builder;
  };
  const saving=store.save(emptyCloudDocument());
  await begin;
  store.dispose();
  release();
  await assert.rejects(saving,/Account changed/);
  assert.equal(store.getRevision(),null);
  assert.equal(rows.has("tenant-a"),true);
  await assert.rejects(store.load(),/Account changed/);
});

test("stale save and delete cannot target a deleted-and-recreated document with the same revision",async()=>{
  const {client,rows}=createFakeBackend();
  const old=createCloudDocumentStore(client,"tenant-a"), other=createCloudDocumentStore(client,"tenant-a");
  await old.load();await old.save(emptyCloudDocument());
  await other.load();await other.removeDocument();
  const replacement=emptyCloudDocument();replacement.tx.push({name:"New document"});
  await other.save(replacement);
  assert.equal(rows.get("tenant-a").revision,1);
  await assert.rejects(old.save(emptyCloudDocument()),/another session changed/);
  await assert.rejects(old.removeDocument(),/another session changed/);
  assert.equal(rows.get("tenant-a").payload.tx[0].name,"New document");
});

test("invalid response leaves initialized revision untouched",async()=>{
  const {client}=createFakeBackend();
  const store=createCloudDocumentStore(client,"tenant-a");
  const from=client.from.bind(client);
  client.from=table=>{
    const builder=from(table);
    builder.maybeSingle=async()=>({data:{user_id:"tenant-b",payload:emptyCloudDocument(),revision:5,created_at:"2026-12-15T00:00:00Z"},error:null});
    return builder;
  };
  await assert.rejects(store.load(),/inconsistent account-owned/);
  assert.equal(store.getRevision(),null);
});

test("missing authorization-header binding fails closed before the data request",async()=>{
  const {client,requests}=createFakeBackend();
  const from=client.from.bind(client);
  client.from=table=>{const builder=from(table);delete builder.setHeader;return builder;};
  const store=createCloudDocumentStore(client,"tenant-a");
  await assert.rejects(store.load(),/Account-bound cloud requests/);
  assert.equal(requests.length,0);
});

test("manual transaction identity preparation is pure and does not regenerate existing IDs",async()=>{
 const {prepareManualTransactionIds,needsManualTransactionIds,emptyCloudDocument}=await import("../cloud/supabase_document_store.mjs");
 const a="00000000-0000-4000-8000-000000000111",b="00000000-0000-4000-8000-000000000112",c="00000000-0000-4000-8000-000000000113";
 const plan={...emptyCloudDocument(),tx:[{date:"2026-12-17",name:"Same purchase",amount:5,manualId:a},{date:"2026-12-17",name:"Same purchase",amount:5}]};
 const original=JSON.parse(JSON.stringify(plan)),pool=[a,b],p=prepareManualTransactionIds(plan,{idFactory:()=>pool.shift()});
 assert.equal(needsManualTransactionIds(plan),true);assert.equal(p.changed,true);assert.deepEqual(plan,original);
 assert.deepEqual(p.document.tx.map(r=>r.manualId),[a,b]);assert.equal(needsManualTransactionIds(p.document),false);
 const unchanged=prepareManualTransactionIds(p.document,{idFactory:()=>{throw Error("unneeded generator");}});
 assert.equal(unchanged.changed,false);assert.deepEqual(unchanged.document,p.document);
 const issued=[a,b,c,"00000000-0000-4000-8000-000000000114"],rekey=prepareManualTransactionIds(p.document,{rekey:true,idFactory:()=>issued.shift()});
 assert.deepEqual(rekey.document.tx.map(r=>r.manualId),[c,"00000000-0000-4000-8000-000000000114"]);
 assert.throws(()=>prepareManualTransactionIds(plan,{idFactory:()=>a}),/unique manual transaction ID/);
 assert.throws(()=>prepareManualTransactionIds(plan,{idFactory:()=>"invalid"}),/Secure transaction identifier unavailable/);
 assert.throws(()=>prepareManualTransactionIds({...plan,tx:[plan.tx[0],plan.tx[0]]}),/duplicate manual transaction ID/);
 assert.throws(()=>prepareManualTransactionIds({...plan,tx:[{...plan.tx[0],manualId:null}]}),/Invalid or duplicate/);
});
