import {auditSandboxBilling} from "../billing/sandbox_billing_audit.mjs";
// Input via an authorized ephemeral private stream; never store raw snapshots in the repo.
// No network, credentials, Stripe API mutations or database writes are made.
try {
 let body="";
 for await(const chunk of process.stdin){body+=chunk;if(body.length>20*1024*1024)throw Error("Snapshot too large.");}
 const report=auditSandboxBilling(JSON.parse(body));
 console.log(JSON.stringify(report,null,2));
 process.exitCode=report.status==="no_summary_discrepancies"?0:2;
} catch {console.error("Billing audit could not run: invalid or incomplete sandbox snapshot.");process.exitCode=1;}
