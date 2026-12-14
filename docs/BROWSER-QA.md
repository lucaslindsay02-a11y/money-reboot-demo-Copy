# Money Reboot Browser QA — Execution Record

**Recorded:** 2026-12-13, America/Chicago  
**Scope:** Current live static demo vs. an older locally mounted checkout.

## Confirmed results

- The **current GitHub code** received a Playwright Chromium smoke-test suite: `tests/browser_smoke.py`.
- The suite covers: horizontal logo, expandable navigation, quick expense entry, Monthly Review, Paycheck Planner allocations, Pro-page switching, mobile menu and JSON backup download.
- The suite uses a **new browser context per test**, with fictional information only. It does not require accounts or touch real bank data.
- In this working environment, Chromium did execute an **older locally mounted checkout** using inlined HTML/CSS/JS at 1365px and 390px widths. Both loaded six dashboard metrics without uncaught JavaScript exceptions, and navigation to Transactions/Budgets worked. This is a **legacy snapshot smoke check**, not validation of the latest Paycheck Planner.
- Network or administrative restrictions blocked navigation from Chromium to the local server and the public Render URL. The production build's full browser tests **have NOT been executed** here.

## Latest-build execution needed (not completed)

Run the tests on a computer or CI runner with access to the GitHub checkout and a permitted localhost server:

```bash
python -m pip install playwright
python -m playwright install chromium
python -m http.server 8765
```

In a **second terminal**:

```bash
MONEY_REBOOT_BASE_URL=http://127.0.0.1:8765 python -m unittest -v tests.browser_smoke
```

Alternatively, set `MONEY_REBOOT_BASE_URL` to the **authorized** public demo URL. Tests use isolated local browser storage, but they do add fictional records, so do not target a real production account.

The installed Playwright/Chromium package here was used for the legacy snapshot check. The current automated suite still requires execution on an accessible copy of the **current** app.

## Manual check list before taking real customers

- [ ] Current Chromium desktop (large and small viewports), Firefox, and Safari/WebKit smoke checks.
- [ ] iOS Safari and Android Chrome touch input, menu, forms, sticky Add Expense button and modal focus behavior.
- [ ] No horizontal overflow at 320px width; logo remains a single line.
- [ ] Change months using arrows while each planning page is open; confirm updates propagate.
- [ ] No duplicate counting of scheduled bills vs. recorded expenses.
- [ ] Saved Paycheck Plan reload and JSON backup/restore across a new browser.
- [ ] No silent local-storage failure or duplicate save success claims.
- [ ] Keyboard-only navigation, Esc to close mobile menu/modals, focus order, screen-reader labels, high zoom and reduced motion.
- [ ] Additional negative-path tests: impossible dates, payment below interest, overallocated paycheck, corrupted backup, blocked storage.
- [ ] Independent review of all finance calculations and page data exposure.
- [ ] Live authenticated-session, tenant-isolation and security tests **after** a provider is approved and staged.

## Launch gate

**FAIL / NOT YET READY** for sensitive live financial data, cloud accounts, or paid subscribers. Static source-code and mock security tests are not equivalent to secure integration tests or browser-based QA.
