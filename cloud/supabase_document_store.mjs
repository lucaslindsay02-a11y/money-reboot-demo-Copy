/**
 * Money Reboot cloud data adapter — NOT WIRED INTO THE DEMO.
 *
 * Requires a separately configured authenticated Supabase client and the
 * reviewed database migration. Never store service_role keys in browsers.
 * No account creation, signup, cloud sync or customer data import is active.
 *
 * Data handling rules:
 * - fail closed if the session is absent, expired or changes identity;
 * - only accept the known top-level demo schema;
 * - keep an optimistic revision to prevent silent multi-device overwrites;
 * - never migrate existing browser data without separate user consent;
 * - reset state after sign-out and explicitly initialize a new account.
 */
const LIST_FIELDS = ["tx", "goal", "debt", "sub", "assets", "bills", "paycheckPlans"];
const OBJECT_FIELDS = ["budget", "billPaid", "review"];
const MAX_BYTES = 1024 * 1024;

function validateDocument(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Financial document must be an object.");
  }
  for (const field of LIST_FIELDS) {
    if (!Array.isArray(payload[field])) throw new TypeError("Missing document list: " + field);
  }
  for (const field of OBJECT_FIELDS) {
    const value = payload[field];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new TypeError("Missing document object: " + field);
    }
  }
  const json = JSON.stringify(payload);
  if (typeof json !== "string") throw new TypeError("Document could not be serialized.");
  // Limit the UTF-8 JSON byte size to match the database CHECK constraint.
  if (new TextEncoder().encode(json).byteLength > MAX_BYTES) {
    throw new RangeError("Document exceeds the safe 1 MB limit. Export it before continuing.");
  }
  return JSON.parse(json);
}

export function createCloudDocumentStore(supabase) {
  if (!supabase?.auth?.getUser || !supabase?.from) {
    throw new TypeError("An authenticated Supabase client is required.");
  }
  let pinnedUser = null;
  let revision = null;
  let initialized = false;

  async function authenticatedUser() {
    const response = await supabase.auth.getUser();
    if (response.error || !response.data?.user?.id) {
      throw new Error("Sign in before accessing cloud financial information.");
    }
    const id = response.data.user.id;
    if (pinnedUser !== null && pinnedUser !== id) {
      throw new Error("Account changed. Clear the previous in-memory state before loading another account.");
    }
    return id;
  }

  async function load() {
    const userId = await authenticatedUser();
    const response = await supabase.from("money_reboot_documents")
      .select("payload, revision, updated_at")
      .eq("user_id", userId)
      .maybeSingle();
    if (response.error) throw new Error("Could not load cloud data.");
    // A sign-out or account switch can happen while a network request is in
    // flight. Never hand back the previous account's document to the UI.
    const confirmed = await authenticatedUser();
    if (confirmed !== userId) {
      throw new Error("Account changed during cloud load. Sign in and reload.");
    }
    pinnedUser = userId;
    initialized = true;
    revision = response.data?.revision ?? null;
    return {
      document: response.data ? validateDocument(response.data.payload) : null,
      revision,
      updatedAt: response.data?.updated_at ?? null
    };
  }

  async function save(payload) {
    const userId = await authenticatedUser();
    if (!initialized || pinnedUser !== userId) {
      throw new Error("Load this user's data before saving. Automatic browser import is disabled.");
    }
    const sanitized = validateDocument(payload);
    let response;
    if (revision === null) {
      response = await supabase.from("money_reboot_documents")
        .insert({ user_id: userId, payload: sanitized })
        .select("revision")
        .single();
    } else {
      response = await supabase.from("money_reboot_documents")
        .update({ payload: sanitized })
        .eq("user_id", userId)
        .eq("revision", revision)
        .select("revision")
        .maybeSingle();
    }
    if (response.error || !response.data?.revision) {
      throw new Error("Cloud save failed or another session changed this data. Reload and reconcile before retrying.");
    }
    if (await authenticatedUser() !== userId) {
      throw new Error("Account changed during cloud save. The previous account may have saved; sign in again before continuing.");
    }
    revision = response.data.revision;
    return { revision };
  }

  async function removeDocument() {
    const userId = await authenticatedUser();
    if (!initialized || pinnedUser !== userId) {
      throw new Error("Load this user's data before deleting a document.");
    }
    if (!Number.isSafeInteger(revision) || revision < 1) {
      throw new Error("No saved document is loaded for deletion.");
    }
    // Check the revision atomically so a stale tab cannot silently delete a
    // newer version saved from another device. DELETE returning no rows is
    // not a success in PostgREST, even if the request itself has no error.
    const response = await supabase.from("money_reboot_documents")
      .delete()
      .eq("user_id", userId)
      .eq("revision", revision)
      .select("revision")
      .maybeSingle();
    if (response.error || !response.data ||
        response.data.revision !== revision) {
      throw new Error("Cloud delete failed or another session changed this data. Reload before deleting.");
    }
    if (await authenticatedUser() !== userId) {
      throw new Error("Account changed during deletion. Check the previous account before continuing.");
    }
    revision = null;
    return { removed: true };
  }

  function resetForSignOut() {
    pinnedUser = null;
    revision = null;
    initialized = false;
  }

  return {
    load,
    save,
    removeDocument,
    resetForSignOut,
    getRevision: () => revision
  };
}

export function emptyCloudDocument() {
  return {
    tx: [], budget: {}, goal: [], debt: [], sub: [],
    assets: [], bills: [], billPaid: {}, review: {}, paycheckPlans: []
  };
}
