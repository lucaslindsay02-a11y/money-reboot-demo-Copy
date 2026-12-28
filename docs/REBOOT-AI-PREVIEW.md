# Reboot AI in the customer workspace

Open a plan in the signed-in app, then select **Reboot AI**. The same assistant is available under **Guided insights** after the planning checklist. The app grants it to Plus, founding and active trial members. The public tour, private practice beta and Basic tier do not mount it.

## What it can answer

- “Can we afford soccer at $65 a month for four months?” uses the selected month’s recorded income less expenses. “And $80 for cleats?” asks how often to apply the extra cost. Choose **Just once** for month one. Compare up to six changes over 1–120 months. The first four months are graphed, with subsequent changes described in the answer.
- “What if I spend $45 less each month?” applies a reduction to total spending. “I want to save $500 in 3 months” rounds the monthly contribution up to cents. Reply “6 months” to try another deadline.
- **Until payday** asks for current cash and an optional cushion. Check the suggested date before calculating. A matching saved paycheck plan can supply the next date. Only unpaid calendar bills due from today through the day before payday count. Review overdue items separately. No balance or paycheck is inferred from monthly cash flow.
- **Find savings** shows separate examples derived from recorded expenses, limits and subscriptions. **Compare months** compares entered expenses with the previous month, even if a month is incomplete.
- The calendar warning covers the next seven days and unpaid entries earlier in the current calendar month. “What is left after bills?” explicitly models unpaid bills for the selected month as additional expenses. Marking bills paid is separate from entering transactions. Check for overlap.

## Privacy and scope

The assistant is read-only. It takes a snapshot while a verified plan is open. It reuses the dashboard budget calculation and never saves questions, decisions, cash inputs or scenarios to the plan. The last six exchanges remain in the open dialog. Closing it, starting over, changing the month or locking the plan clears the conversation. It cannot initiate payments, edit transactions, access a bank or advise on investments, tax or legal issues.

A small example-based intent matcher and validated parsers run locally. For unrecognized topics, a browser with an already installed Prompt API language model may offer an optional topic suggestion. On selection it processes a single redacted question on the device. The model never receives the plan or chat history. Only an allowed topic can be suggested. The user confirms that topic and the app computes the figures. It never displays generated prose or accepts generated amounts. There is no remote model service, API key, automatic model download or per-question provider charge. Unsupported browsers keep the calculation and conversational tools. This is a scoped assistant, not general-purpose financial advice.

## Implementation and testing

The customer entry point is beta-assets/trial-tools.mjs. The coach modules contain the dialog, language routing, financial calculations and calendar handling. The separate legacy reboot-ai.js demonstration is not loaded in the customer build. Keep the private workspace release digest and access checks intact.

Run `node --test tests/coach.test.mjs tests/reboot_ai.mjs` and `node scripts/build-public-site.mjs`. Follow the public browser job in .github/workflows/manual-browser-qa.yml to exercise the shipped files against a simulated account with fictional balances. Never use customer records for testing. The optional Prompt API boundary has simulated success, refusal and failure tests. Verify on a compatible browser before making claims about availability on a particular device.
