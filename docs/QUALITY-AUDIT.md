# Money Reboot — Quality Audit & Release Checklist

**Audit date:** 2026-12-13 (America/Chicago)  
**Product state:** Demonstration prototype. NOT production-ready for actual customer financial information, subscriptions, or bank integration.

## Completed in this audit pass

- Month-arrow navigation now dispatches a change event, refreshing listeners in Pro, Savings, Bills, Monthly Review, and other views.
- Date validation rejects impossible calendar dates in backup imports, one-time bills, and quick expense entry.
- Default date uses the browser's local calendar rather than UTC.
- Debt payoff calculator checks valid amounts/APR, distinguishes interest-only shortfall from very long payoff, and explains scenario assumptions.
- Debt APR entries capped at 100% and imported APRs exceeding 100% rejected.
- Saving local demo data now displays a visible warning if browser storage fails.
- The Paycheck Planner displays unpaid scheduled bills between paychecks, lets users allocate discretionary categories, shows unassigned cash or a shortfall, and never moves money.
- Paycheck drafts preserve cents, avoid unsupported allocations, and can be exported/imported with validated JSON backups.
- Expandable navigation headings no longer inadvertently hide the active Monthly Review or Paycheck Planner page.
- Paycheck Planner added to the Plan Ahead group without removing any existing tools.

## Automated verification performed

1. **29 baseline checks passed** — JavaScript parsing, payoff calculations (including 0% APR, very small payments, APR out of range), strict backup dates including leap years, month propagation, error warnings and existing navigation checks.
2. **15 Paycheck Planner checks passed** — leap day, invalid month, year crossing, unpaid vs. paid bill inclusion, cross-month dues, February month-end clipping, backwards dates, paycheck-plan backup preservation, invalid range and APR rejection, grouped navigation and cent/buffer guardrails.
3. **Simulated UI flow passed** — opening Paycheck Planner, calculating unpaid bills, allocating funds, saving a draft, rejecting an overallocated plan, and returning to another page.
4. **Source compatibility checks passed** — all scripts parse and index links to existing Pro, Bills, Savings Coach, Monthly Review and navigation features remain intact.

These are targeted code-level and simulated tests, not exhaustive end-to-end browser testing.

## Must complete before a public paid launch

- [ ] Manual desktop QA in current Chrome, Edge, Firefox and Safari.
- [ ] Manual mobile QA on representative Android and iOS screens, including the menu, forms, dialogs and sticky controls.
- [ ] Test keyboard navigation, screen readers, reduced motion, zoom at 200%, contrast and WCAG 2.2 AA criteria.
- [ ] Independent financial-math review across unusual APRs, payoff scenarios, recurring dates, budget periods, cents and large datasets.
- [ ] Stress-test backup/import/export, failed storage, unexpected refreshes, invalid/corrupt local data and data-loss recovery.
- [ ] Build secure customer authentication, authorization, encrypted transport, a protected server database, audit logging, account recovery, backup and deletion.
- [ ] Conduct a security and privacy assessment before accepting actual financial information.
- [ ] Obtain appropriate privacy/terms/cancellation documents and confirm the business/legal setup.
- [ ] Add and test billing only after user approval of costs and a production-ready backend.
- [ ] Complete usability testing with independent first-time users, review comprehension and pain points, and verify subscription demand.

## Manual smoke test script

1. Load the demo in a clean browser profile; confirm the prominent one-row logo and expandable navigation.
2. Switch months using arrow buttons; check that Monthly Review, Pro and Savings views change coherently.
3. Enter a sample expense with Quick Add, then edit and delete it; confirm totals and category alerts update.
4. In Bills Calendar, add an unpaid recurring bill on day 31, then test February clipping; mark it paid.
5. In Paycheck Planner, set a date range crossing months; confirm unpaid bills appear only once and previously paid bills are excluded.
6. Try a paycheck of $2,000 and allocations exceeding the paycheck; saving must be unavailable and the shortfall explained.
7. Save a balanced plan, reload it, export JSON, clear demo entries only after backup, and import the JSON; ensure the plan and bills return.
8. Navigate directly among Pro, Paycheck Planner, Bills, Monthly Review and Overview; only the selected page should be visible.
9. Repeat important interactions in narrow/mobile view and via keyboard.

## Design principles

- Plain-English wording beats financial jargon.
- Ask for the minimum inputs necessary.
- Explain inputs, outputs and assumptions where users need them.
- Never imply a hypothetical balance, suggested amount, checked bill or saved goal equals real money movement.
- Prevent silent data loss; prefer explicit, reversible actions.
- No paid integrations or production claims without verified readiness.
