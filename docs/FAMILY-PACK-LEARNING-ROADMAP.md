# Money Reboot — Family Pack Learning Roadmap

**Status:** Product concept only. No child accounts, family subscriptions, real banking, payment collection or child data processing is enabled.

## Confirmed product direction
- An optional **Family Pack add-on at +$2.99/month**, added to whichever adult subscription the parent has. This is proposed pricing, not an active Stripe product.
- Keep the primary Money Reboot app professional and adult-focused, with the family experience in a separate parent-controlled area.
- Do not call the product "Money Reboot Kids".
- **Selected working name: Money Reboot Academy** for the in-app family financial education experience. The optional add-on remains **Family Pack (+$2.99/month)** on the adult subscription. Keep the main Money Reboot dashboard adult-focused. Naming is **provisional pending trademark clearance**, particularly because similar “Reboot Academy” uses exist. Until cleared, customer-facing material should continue using the generic **Family learning** label. Do not suggest accreditation, academic credentials, or a separate institution.
- First version is financial education through **fictional money and simulated banking only**.

## Product experience
The parent sees a discreet "Family learning" entry in their account, rather than a cartoonish top-level tab. The learner gets separate age-appropriate lessons and practice exercises. Visual style: polished typography, deep slate/emerald palette, restrained visual rewards, accessible controls and no mascot-heavy elements.

### Three tracks
1. Ages 6–9: earning, saving, needs vs wants, spending tradeoffs.
2. Ages 10–13: weekly budgets, saving goals, practice checking/savings, debits, statements and simple interest.
3. Ages 14–17: paychecks, taxes, credit basics, fraud prevention, banking terms and planning for independence.

### Parent controls
Parental oversight of lessons and fictional balance exercises. Do not create child-identifying accounts or persistent profiles in the first prototype.

## First pilot: parent-only sandbox
- Parent operates a fictional money simulator and age-adapted lesson previews.
- No child signups, names, birthdays, emails, photos, location tracking, behavioral analytics, social feed, bank links, transfers or real-money rewards.
- Avoid collecting children's personal information before privacy controls and legal review are complete.
- No subscription charge or entitlement changes during the prototype.

## Billing design — not active
An explicit optional +$2.99/month add-on. Any subsequent server feature gating must verify a paying parent's active core plan and a separate Family Pack entitlement. Cover cancellations, proration, Stripe Tax and clear consent before creating live prices. Never unlock via browser localStorage.

## Child privacy launch gates
Complete a COPPA and applicable child-privacy review before allowing child accounts, saved child profiles or behavioral analytics. Plan parental notice and verifiable consent where applicable, data minimization, retention/deletion, parent access controls, incident handling, and security QA. Keep the parent financial workspace separate.

## Development order
1. Main Money Reboot launch security and reliability.
2. Parent-only fictional lesson/simulation prototype.
3. Parent feedback and naming/trademark review.
4. Consent and privacy/security engineering for child profiles, only if justified.
5. Separate release approval for any paid family functionality.

## Prototype implementation (December 15, 2026)
- Added `family-learning.html`, a self-contained, parent-operated preview with three difficulty tracks, two fictional banking balances, deposit/save/spend/reset actions, and three discussion scenarios.
- The main app exposes only a subdued **Family learning · Preview** link in the account utility row. The adult dashboard and existing membership gates are unchanged.
- This page does not collect names, ages, addresses, financial account details, answers or learning progress; it uses in-memory fictional numbers only and no cloud backend. It has an explicit non-accredited, non-banking, no-real-money disclosure and `noindex` metadata.
- Added a browser regression test for the link, learning tracks, banking transfers, decision prompts and unchanged browser storage.
- **Not a child-directed launch**: no child accounts, no real banking integration, and no Family Pack payment activation. Current public-facing label remains generic pending trademark review of Money Reboot Academy.

## Academy Points prototype
- Learners earn **50 Academy Points** when a parent marks each lesson complete and **20 Academy Points** for a correct decision challenge. Each lesson and challenge can award points only once per page visit.
- Three non-monetary milestones award **achievement badges at 50, 150 and 300 points**; there are 360 points available in the current six-lesson/three-scenario demonstration.
- Points are **not money**, have no cash value, and cannot be redeemed, bought or transferred. Never connect them to paid rewards or behavior-based advertising.
- This preview uses in-memory state only; refreshing or leaving resets points and badges. Persistent learner progress is **deliberately deferred** until child privacy controls, parental consent (where required), and server-side entitlements are reviewed.
- Future concept: optional parent-approved printable progress certificate and lesson unlocks. No permanent child profile, rankings, public leaderboards, or social competition.

## Course-based academy redesign — current prototype
- **Replaced the open-ended playground** with a school-like **course catalog** and a dedicated classroom. Users must choose a course and enter it to access lessons and any practice tools.
- Four introductory classes, two assessed lessons each: **Money Fundamentals**, **Saving & Goal Setting**, **Banking 101**, **Smart Spending & Safety**. No prerequisite course required; within each course, lessons proceed sequentially.
- Each lesson contains an explanation, a multiple-choice knowledge check, retry feedback on incorrect answers, and a passed state. The next lesson is unlocked by correctly answering the current lesson's question.
- **Banking practice is available only during Banking 101 lesson 2**. The lesson requires completing a fictional checking-to-savings transfer before its quiz can pass.
- Points now reward **passing a lesson knowledge check**, not merely clicking a completion button: **40 points per lesson**, **320 total**. Milestone badges unlock at **40, 120 and 240 points**. Completed courses show on the visit-only transcript.
- **No separate child accounts, persistent quiz data, backend analytics, subscription charges, or real financial transfers**. Progress and points remain session-only; refresh clears the in-memory transcript.
- Course content is a starter educational prototype, not a full accredited curriculum. Further pedagogical and child-safety review is required before rollout.

## Final exams and certificates
- After passing both lessons, the student enters a **three-question course final exam**. At least **two out of three** correct answers are required to pass. Unsuccessful attempts can be retried without any points awarded.
- Final exams contain separate scenarios and cannot be accessed before the course's guided lessons are passed. Graduation and the course transcript now require a **passed final exam** rather than just finishing the lessons.
- A passed final exam awards **20 additional Academy Points**, once per course. Each course earns up to **100 points** (2 × 40 lesson points + 20 final exam points). Across four courses the demonstration total is **400 points**.
- Printable **course-completion certificates** are available only after a passed exam. Certificates intentionally have no child names, identifiers, stored records, accreditation claims or employment/academic credentials; printing stays local to the browser.
- All course progress, achievements and exam answers remain in memory for the current page visit only; reload clears them. Do not promise permanent certificates or academic credit.

## Expanded curriculum architecture — 41 real classes
- **41 functional classes**, including the original four and **37 new authored classes**, across **nine pathways**: Foundations, Banking, Budgeting, Earning, Credit, Safety, Investing, Business, and Life Skills.
- **119 guided lessons** (eight from the first four classes plus 111 new lessons), each with educational content, a multiple-choice knowledge check, and a short explanation of the answer.
- **41 cumulative course assessments**, each requiring at least two of three correct answers. The 37 expanded courses have 111 separately authored fictional scenario questions, rather than copied lesson questions. The original four retain their existing distinct assessment questions. These are practice assessments, not professionally validated exams.
- **41 course-specific, fictional practical assignments**, each with a scenario and three explicit steps; completion certificates are unlocked **only after lessons, the course assessment, and parent-confirmed project review**. Project work is discussed or done on paper and is never collected by the site.
- Users can **choose which course to take**, filter by one of nine pathways, search titles/topics, and resume within the page visit. The catalog displays completion status and shows a session-only transcript. The curriculum is an initial educational library, **not** a promise that each course contains hours of instruction.
- Point awards remain **40 per passed lesson and 20 per passed course assessment**. Parent-confirmed projects do not award extra points; no redeemable rewards, saved child records, bank data, or payments are enabled.
- **Long-term expansion backlog:** strengthen each course with illustrated worked examples, scenario-based practice, larger independent question banks, assessments with age-level differentiation, additional units, capstone quality rubrics, and educator review; then expand toward **100+ courses** across beginner, intermediate and advanced pathways. Do not market the backlog as launched.
- Before any permanent learner transcript, saved coursework or child-facing accounts, complete parental consent/privacy, accessibility, child-safety, security, curricular quality and payment-entitlement reviews.


## Financial Independence Lab — first-month simulation
- A standalone, parent-guided fictional scenario exercise with three income profiles, gross-to-net paycheck illustrations, seven adjustable budget choices, fixed insurance/phone costs, and a scenario-specific emergency.
- Students compare cash, emergency reserves and projected credit balances before and after an unexpected expense. They can choose cash, reserve-first or hypothetical card funding, revise their original budget, or restart.
- An underfunded budget is explicitly identified as a shortfall rather than a successful payment; unfunded emergency contributions cannot be used to cover a surprise. Debt balances and other allocations are projections, not payment records. No interest, employer matches, growth, or real transfers are modeled.
- The exercise does not add Academy Points, collect learner data, store progress or enable payments. Leaving the existing Academy catalog resets its visit-only progress. Fictional amounts are not localized cost estimates or recommendations.
- Next expansion: multi-month cash flow, irregular income, payment timing, separate funded-versus-planned allocations, graded reflection and accessibility/educator review.


## Your First Year — advanced independence challenge
- Twelve sequential fictional months with carried cash, reserve, debt and retirement balances; known take-home pay changes, revealed expenses, and monthly revision before commitment.
- Fixed modeled essentials of $1,320 plus adjustable food, discretionary spending, extra credit payments, reserve transfers and retirement transfers. Debt uses an explicitly simplified 2% monthly opening-balance interest charge (24% nominal APR), a $50 minimum capped at balance, and a fictional $2,000 limit on new charges. No actual account terms or investment growth are modeled.
- Cash must be nonnegative to commit. Students may reduce discretionary allocations or use opening reserves; event-only credit funding increases debt. All transfers and payments are recorded in integer cents, with a cumulative monthly balance history and year-end feedback.
- No points or rewards, real data, real transactions, learner identifiers, or persistence. It is a separate session-only practice lab; the first-month exercise remains available. Browser QA and educational review are required before release.


## Applied knowledge-check quality standard
- Rewrite all 119 lesson checks with new scenarios or numbers instead of copying worked examples or asking students to repeat definitions. Distractors should reflect plausible misconceptions and the correct answer must be unambiguous under stated assumptions.
- Display the actual question, give non-answer-revealing retry guidance after a wrong choice, and explain the reasoning after a correct choice. Preserve existing points, project and final-assessment requirements.
- Automated checks cover visible prompts, feedback and structural distinction between lesson questions and final assessments; they do not replace human educational review or prove assessment difficulty.


## Calculated responses for advanced lessons
- 25 quantitative checks across 18 courses require an entered dollar amount or percentage rather than selecting from a list. Questions cover pay, debt, interest, compounding, business profit, emergency costs, and other practical applications.
- Accept conventional numeric formatting, validate cents or percentage precision, award points only after a correct response, and preserve post-success reasoning. Other qualitative lessons retain multiple choice. No answers or entered values are transmitted or saved.
- The exercises are educational practice, not validated professional assessments. New browser tests cover wrong answers, invalid input, keyboard submission, cents and percentages.


## Applied final exams
- 30 quantitative final questions across 23 courses now require calculated numeric entries instead of answer recognition. Mixed exams require all three answers correct before a course project unlocks; other exams retain their existing two-of-three threshold. Retakes remain available without penalty.
- Numeric input accepts ordinary dollar formatting and up to two decimal places; incorrect or invalid attempts do not reveal solutions or award points. No learner input is saved. Tests verify the revised Money Math exam and project gate.


## Multi-step applied final scenarios
- Replaced 15 simple quantitative final questions across 12 existing courses with multi-step fictional problems: housing affordability and moving costs, gross-to-net pay including stated overtime rates, loan fees and card interest, growth after fees, business profit and cash-flow timing, education grants, annual vehicle costs, insurance deductibles/coinsurance, freelance tax set-asides, and weekly budget allocations.
- Each problem provides the assumptions needed for its calculation. The dollar amounts and rates are fictional examples, not current market, payroll, tax or insurance guidance. Existing numeric entry and mastery requirements remain unchanged.
- Browser test covers the new paycheck exam and checks that a gross-pay response does not pass a take-home-pay question. Broader educational review remains recommended.
