# Reboot AI — guided preview

**Status: calculation-based, fictional-data-only preview. Not generative AI.**

## What is available

The Money Reboot Plus panel includes a Reboot AI conversation interface with six suggested prompts and free-text input. It answers recognized questions using **only** a local snapshot of the currently selected month's sample records:

- Top spending categories and documented income minus expense differences.
- Monthly subscription run-rate, explicitly excluded from a second addition to recorded spending.
- Current-month category limits and over-budget differences.
- Savings-goal amounts needed to reach an entered target over 12 months.
- Debt balances and the highest APR entered, with a link by name to the existing Debt freedom planner.
- Simple what-if changes to monthly income or expense amounts over a selected number of months.

Answers call out the calculation and its assumptions. The what-if calculations do not forecast actual transactions, taxes, interest, due dates, or fund movements.

## Design and privacy boundaries

- No network requests, model credentials, prompt logging, storage writes, or chat history persistence. All questions stay in the current page session.
- The preview refuses to operate when a signed-in Future Planner cloud workspace is active. Questions can be asked in Local Demo only.
- A document swap via the app's documented `replaceDocument` API clears chat history.
- All messages are inserted as `textContent`, not user-generated HTML.
- Existing budgeting, account, billing, and cloud save behavior is unchanged.
- This does **not** replace a professional financial adviser or provide investment guidance.

## Test coverage

`node --test tests/reboot_ai.mjs` covers period filtering, category totals, budget exceptions, subscriptions, what-if arithmetic, debt/goals, missing data, unknown questions, and invalid numeric values.

The existing GitHub Actions QA workflow remains manual-only and now includes this test. No automatic or browser-based QA runs are implied.

## Next phase before calling it generative AI

Design an authenticated, rate-limited server-side endpoint with a model provider key kept in managed secrets; explicit consent and purpose limitation before sending financial information; data minimization and redaction; robust error/timeout handling; human-readable source citations to the app's calculated facts; prompt-injection and abuse tests; privacy/retention/security assessment; and full browser QA. Do not enable real bank-account data or paid subscriptions until release gates are satisfied.


## December 16 calculation hardening (staged)
- The calculation module accepts a single recurring monthly change over 1–120 whole months and explicitly identifies the default 12-month duration.
- Unsupported frequencies, competing dollar amounts, malformed numeric strings and ambiguous directions prompt clarification rather than producing an apparently precise projection.
- Local regression suite: 15 tests passed. The module remains staged behind the paid-feature lockout; this change does not load or activate the Plus chat UI, connect a model, or transmit data.
