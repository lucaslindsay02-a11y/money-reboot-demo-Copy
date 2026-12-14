# Money Reboot — browser QA remediation (2026-12-14)

## Actual QA result (before changes below)

GitHub Actions run [49342188449](https://github.com/lucaslindsay02-a11y/money-reboot-demo-Copy/actions/runs/49342188449), on commit `9856064e3751182f4fb7ea5ef6adf138e1722d37`:

- Node unit/contract job: **40 passed, 0 failed**.
- Browser smoke job: **15 executed, 12 passed, 3 failed**.
- Browser failures:
  - `test_13_rainbow_color_picker_persists_and_resets`: the page body's radial gradient was unchanged after selecting blue.
  - `test_14_plus_shows_read_only_comparison_without_a_subscription`: an assertion counted three hidden Stripe **test-only** buttons in the DOM rather than checking visible controls.
  - `test_15_plus_status_fails_closed_for_signed_out_visitors`: the same mistaken assumption that hidden test-only buttons would not exist in the DOM.

Previous run [49341513664](https://github.com/lucaslindsay02-a11y/money-reboot-demo-Copy/actions/runs/49341513664) stopped at the webhook contract test (39/40); the contract test assertion was corrected, and the next run passed all 40 Node tests.

## Changes in source, not yet full-suite verified

- `enhancements.css`: body radial gradient uses `--mr-theme-haze` with original #103527 fallback.
- `accent-picker.js`: selected themes set the dark canvas custom properties `--mr-theme-haze` and `--bg`; Reset removes these overrides. The rest of the CSSOM/inline recolor feature remains in place.
- `index.html`: cache-bust updated accent assets; debt APR display is HTML-escaped before insertion into `innerHTML`.
- `tests/browser_smoke.py`: the Plus read-only checks count **visible** controls, while explicitly requiring the three test-only checkout controls to stay hidden when signed out. A new test injects a malicious fictional debt APR into a snapshot and checks that it does not create HTML.
- Browser mechanism for CSS custom-property gradient/color was independently verified in local Chromium using an isolated HTML fixture; this is **not** a substitute for the full deployed app QA run.

## Required verification

1. Start a **new** manual QA workflow on the latest main branch to run all 40 Node tests and all 16 browser smoke tests. Do not mark passed until both jobs are green.
2. If the new browser test fails, inspect logs and fix the actual issue; avoid weakening access-control assertions.
3. Publish the latest reviewed GitHub commit to Render and confirm the live deployment SHA matches GitHub.
4. Keep Stripe in sandbox and real financial entry disabled until full production security, privacy, tax and paid-entitlement gating reviews are done.

## Follow-up QA run and sidebar fix

Run [49383383731](https://github.com/lucaslindsay02-a11y/money-reboot-demo-Copy/actions/runs/49383383731) executed the latest previous changes at commit `35b98f19118f398944af44082635a3a672e094e9`:
- Node job **passed**.
- Browser suite: **16 tests run; 15 passed, 1 failed**.
- The two Plus lockout assertions and the added debt APR HTML escaping test passed.
- Remaining failure: `test_13_rainbow_color_picker_persists_and_resets` reported that the sidebar gradient did not change. The prior body-gradient failure was resolved.

Remediation now committed:
- `accent-picker.js`: explicit, hue-rotated custom properties for sidebar (desktop/mobile), ordinary panels, logo, primary buttons, Plus nav, account login, and picker text. Reset removes all overrides.
- `accent-picker.css`: scoped selectors for the customized theme read these properties; the default palette stays unchanged.
- `index.html`: updated accent assets' cache keys to prevent an old browser copy.
- Tested the gradient custom-property mechanism (change and reset) using an isolated local Chromium page; validated matching JS/CSS properties and JS syntax. This is not a full app QA pass.

**Next:** rerun the manual QA workflow on latest main. Do not deploy to the public site as a final verified release until both jobs pass.

## Third manual QA run and Plus hero theme fix

Run [49391327017](https://github.com/lucaslindsay02-a11y/money-reboot-demo-Copy/actions/runs/49391327017), commit `8120aa9f4a35b64c8d417088b703301bfc5479d4`:
- Node: **40 passed, 0 failed**.
- Chromium: **15 of 16 browser tests passed**.
- The previously failing sidebar and dark-canvas checks passed.
- One failure remains: `test_13_rainbow_color_picker_persists_and_resets` checks the first (mounted but hidden) `section`, which is a separately styled Plus hero; its radial background did not recolor.

The revised theme now defines explicit CSS custom properties for the Plus hero's glow and two dark gradient stops. `accent-picker.css` applies them using a customized-theme selector, and `index.html` refreshes CSS/JS cache keys. The JavaScript parses successfully and a source-level property/selector/reset consistency check passed.

**Not yet fully revalidated:** start a new manual GitHub Actions QA on the current main branch. Keep the live Render website on the last deployed commit until the Node and Chromium jobs both pass.
