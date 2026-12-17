// Input: exactly one JSON aggregate from disposable PostgreSQL fixture.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const result=JSON.parse(readFileSync(0,"utf8"));
assert.deepEqual(result,{
 request_count:2,pending:1,processing:1,unknown_status:0,
 has_session:1,has_plan:0,has_membership:1,has_checkout:1,has_stripe_events:2,has_family_state:1,
 has_renewal_claim:1,has_renewal_quote:1,has_renewal_allowlist:1,
 has_bank_connection:1,has_bank_intent:1,has_bank_rows:1,has_bank_receipts:1,has_bank_allowlist:1,
 has_storage:2,has_restrict_dependency:2,automatic_erasure_permitted:false,provider_state_verified:false
});
console.log("Closure triage: aggregate-only, owner-isolated review flags; erasure always blocked.");
