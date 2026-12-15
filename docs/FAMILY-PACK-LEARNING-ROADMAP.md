# Money Reboot — Family Pack Learning Roadmap

**Status:** Product concept only. No child accounts, family subscriptions, real banking, payment collection or child data processing is enabled.

## Confirmed product direction
- An optional **Family Pack add-on at +$2.99/month**, added to whichever adult subscription the parent has. This is proposed pricing, not an active Stripe product.
- Keep the primary Money Reboot app professional and adult-focused, with the family experience in a separate parent-controlled area.
- Do not call the product "Money Reboot Kids".
- Latest owner-preferred working name: **Money Reboot University** for the in-app family financial-learning program; previous working name was Reboot Academy. The optional subscription remains **Family Pack (+$2.99/month)**. **Naming is provisional and not cleared for public use.** In Texas, “university” is a protected term in certain official business/institution names, and education-related use could require special review or permission; obtain a Texas education/business-law determination before any customer-facing university branding. The parent feature can meanwhile use the neutral label **Family learning**. Do not imply degrees, accreditation, college credit, or affiliation with a university.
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
