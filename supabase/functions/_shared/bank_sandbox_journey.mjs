// Operator test only. No user parameters, no browser, and no persistent storage.
// Test Hosted Link issuance separately from Plaid's programmatic Sandbox Item.
// A fixture token cannot prove that a customer finished Hosted Link.
import { createPlaidSandbox } from './plaid_sandbox.mjs';
import { applyTransactionBatch, collectTransactionBatch, previewTransactions, summarizeReview } from './bank_transaction_sync.mjs';

export async function checkSandbox({ read, fetcher = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)) }) {
  const report = {
    ok: false, stage: 'configuration', linkIssued: false, linkPending: false,
    fixtureRequested: false, exchanged: false, rows: 0, eligible: 0, excluded: 0,
    previewRows: 0, replayStable: false, followupChanges: null,
    removed: false, revoked: false, needsReview: false
  };
  let provider, access;
  try {
    if (typeof document !== 'undefined') return report;
    provider = createPlaidSandbox({
      clientId: read('MONEY_REBOOT_PLAID_SANDBOX_CLIENT_ID'),
      clientSecret: read('MONEY_REBOOT_PLAID_SANDBOX_SECRET'),
      enabled: true, fetcher
    });
    report.stage = 'hosted-link';
    const issued = await provider.createHostedLink(crypto.randomUUID());
    report.linkIssued = true;
    report.stage = 'link-status';
    const status = await provider.getHostedResult(issued.linkToken);
    report.linkPending = status.status === 'pending';
    if (!report.linkPending) return report;

    report.stage = 'fixture';
    report.fixtureRequested = true;
    const token = await provider.createFixtureToken();
    report.stage = 'exchange';
    access = (await provider.exchange(token)).accessToken;
    report.exchanged = true;
    report.stage = 'sync';
    const batch = cursor => collectTransactionBatch({
      cursor, maxPages: 6, maxRestarts: 1, fetchPage: c => provider.syncPage(access, c)
    });
    let initial;
    for (const delay of [0, 1000, 2000, 3000, 4000]) {
      if (delay) await sleep(delay);
      try {
        initial = await batch('');
        if (initial.changes.length) break;
      } catch (e) {
        if (e?.code !== 'PRODUCT_NOT_READY') throw e;
      }
    }
    if (!initial?.changes.length) return report;
    const first = applyTransactionBatch([], initial);
    report.stage = 'followup';
    const next = await batch(initial.nextCursor);
    report.followupChanges = next.changes.length;
    const rows = applyTransactionBatch(first, next);
    const replay = applyTransactionBatch(rows, next);
    report.rows = rows.length;
    report.replayStable = JSON.stringify(rows) === JSON.stringify(replay) &&
      new Set(rows.map(r => r.id)).size === rows.length;
    report.stage = 'review';
    const summary = summarizeReview(rows);
    report.eligible = summary.eligibleForReview;
    report.excluded = summary.excluded;
    report.previewRows = previewTransactions(rows).length;
    if (report.eligible && report.replayStable && report.eligible + report.excluded === report.rows)
      report.stage = 'removal';
  } catch (err) {
    if (['provider_unreachable','provider_request_failed','provider_invalid_response','PRODUCT_NOT_READY',
      'invalid_transaction','invalid_sync_page','sandbox_not_configured','RATE_LIMIT_EXCEEDED'].includes(err?.code))
      report.error = err.code;
  } finally {
    if (access) {
      try {
        report.removed = (await provider.disconnect(access)).revoked === true;
        if (report.removed) {
          // Only the known token from this fixture, after a successful removal.
          try { await provider.syncPage(access, ''); }
          catch (e) {
            // Plaid documents ITEM_NOT_FOUND after /item/remove. Neither error
            // on its own substitutes for a successful removal response.
            if (['INVALID_ACCESS_TOKEN', 'ITEM_NOT_FOUND'].includes(e?.code)) {
              report.revoked = true;
              report.revocationCode = e.code;
            }
          }
        }
      } catch { /* A lost response requires review. Never replay exchange or removal. */ }
    }
    report.needsReview = report.fixtureRequested && !(report.removed && report.revoked);
    report.ok = report.stage === 'removal' && !report.needsReview;
    if (report.ok) report.stage = 'complete';
  }
  return report;
}
