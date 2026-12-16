# Academy saved progress: privacy-first release contract

Status: design and offline validation only. Do not enable collection in production.
The current Academy remains a parent-operated fictional, session-only preview.
The existing account app uses Supabase Auth in auth.js, verifies membership in plus-membership.js, and maintains financial workspace drafts in cloud/cloud_workspace.mjs. Academy must not share those financial records or infer authorization from the browser.

## Minimal first release
- An adult account explicitly enables Academy progress after reviewed consent and notices. No independent child sign-in.
- Parent creates anonymous numbered learner slots; server-generated IDs, no names, ages, birthdays, contacts, school details, answers, free text, device fingerprints or precise activity logs.
- Each record stores a curriculum version, a known course ID and bounded sequential completed-lesson count, exam-pass and parent-confirmed-project flags. Points and resume position are derived. Do not claim that client-reported completion proves mastery.
- Separate Academy records from financial workspaces and subscription details. Parent can review, export and delete records without buying a subscription; entitlement is checked on the server for new paid course access, not as a condition of deletion.
- No tracking or third-party analytics in learner pages; avoid embedding personal details in logs, URLs or error reports. No anonymous write access, local persistence, or automatically syncing existing demo state.

## Security boundary
Use verified adult account identity; server establishes ownership from auth, never a submitted owner ID. Require explicit authorization and parent consent state for learning writes, separate from payment. All exposed tables require row-level security and owner-scoped SELECT, INSERT, UPDATE and DELETE (UPDATE uses USING and WITH CHECK); anonymous access denied. Avoid user-editable metadata as authorization. Validate allowlisted, versioned progress server-side; cap slot counts and payload size. For parent-confirmed project status use an explicit parent-controlled workflow; never imply a child cannot access an unattended adult browser. No privileged keys in client code. Keep updates atomic and monotonic except deliberate reset/deletion; check revision when merging and prevent stale clients from resurrecting deleted records.

## Release gates
1. Review applicable child privacy and consent obligations with qualified counsel; establish data retention/deletion, parent notice and consent verification, breach response and provider terms. Parent-managed slots do not automatically eliminate child privacy obligations.
2. Implement isolated staging schema and versioned curriculum mapping, owner isolation and entitlement checks; run database security advisors and test authenticated owner, other adult, anonymous and expired membership cases.
3. Verify session isolation on logout/account switch, deletion, concurrent writes, malformed payloads, retry/resume and privacy notice accessibility. Audit logs and dependencies.
4. Parent dashboard: current course, next lesson, completed courses, exams passed, projects pending, totals by pathway. Avoid collecting wrong answers or declaring skills mastered without evidence.
5. Explicit release approval before enabling actual data storage or paid access.

The offline module academy/progress.mjs implements the bounded progress shape, merge and summary helpers; it neither authenticates users nor persists/transmits records. It is not a security boundary and must not be used alone to authorize a write.

Reference: https://supabase.com/docs/guides/database/postgres/row-level-security


## Session progress report preview
The Academy now includes a parent-guided report calculated from the same in-memory practice state as the classroom. It shows lesson/exam/course totals, progress by pathway, next lessons, pending exams and projects, and completed certificates. The report introduces no personal data fields, authentication, storage, analytics, or network transmission; reload still resets progress. It is not an authenticated parent dashboard or a verified transcript. Browser coverage checks navigation and reset behavior before release.


## Guided navigation
The catalog recommends Money Fundamentals for a new visit, resumes an unfinished course with one action, and advances to the exam or project when ready. Course status filtering and a clear-filter empty state help users locate a specific class. The report is accessible directly from the catalog, including on mobile. Recommendations reflect current-visit state only; no persistence, age profiling or tracking is introduced.


## Optional parent-held practice backup
An explicit download saves a versioned JSON file to the parent's own device. The file is unencrypted and editable, contains only course IDs and bounded milestone flags/counts, and is not a verified transcript. Restore is manual, reads the selected file locally, rejects invalid or oversized records, shows a summary, and requires an explicit replacement confirmation. No uploads, browser persistence, online profiles, or automatic save are enabled. Parents must keep the file private and use a separate file for each learner. Restoring does not prove assessment integrity, and cloud learner storage still requires the release gates above.


## Anonymous current-visit learner slots
Up to six numbered practice learners can switch independently within the parent-guided preview. Each slot has a separate validated in-memory progress snapshot and next-course pointer. Switching clears stale classroom and report state, and removal requires explicit confirmation. No names, identifiers beyond session-only slot numbers, accounts, automatic persistence or network writes are introduced. Reload resets all slots; the parent can manually keep separate progress backups. This is not authenticated multi-user access control and does not replace the required privacy and cloud-storage review.


## Ordered curriculum
Only the first unfinished course may be entered; completing its lessons, final exam and parent-reviewed project unlocks the next course. Completed courses remain available for certificate review. Search and pathway filters do not bypass the lock. Each learner has an independent sequence. Backups with progress outside the ordered prefix are rejected without changing current progress; older non-sequential backups may therefore require reconciliation. The preview is still client-controlled and its editable backup files do not prove that assessments were actually passed. Server-side milestone verification and authenticated storage remain release requirements.

## Staged cloud request hardening

All five staged Academy RPCs now require the account ID verified immediately before dispatch as a consistency guard. Each RPC checks it against the authenticated JWT identity inside the database before accessing any data; owner-scoped row policies still determine authorization. The guard prevents a request queued for one account from creating, reading, saving or deleting a slot under a different account if the session changes during dispatch. The transport also rejects late responses after logout or switching accounts. No client-supplied ID grants access.

Independent privileged approval and Family Pack entitlement flags default to false. Both are required for slot creation and saving progress; the learner cannot change either. Export/read and deletion remain available to the authenticated owner after consent withdrawal or membership lapse. These flags are synthetic staging fixtures, **not** actual consent verification or billing integration. SQL regression tests cover both denied-write scenarios, account switching across every RPC, and unchanged data following a rejected request. The private tables and public RPCs still have no runtime grants; all permission grants in tests exist only within the disposable CI database.

Before activation, connect reviewed parental verification and actual server-managed billing state, enforce session revocation/freshness and retention, complete the parent sync user experience, verify the API with real authenticated adult test accounts containing synthetic records only, and obtain the release approval described above. Do not automatically upload preview data.

## Staged parent workspace controller

`academy/parent-workspace.mjs` orchestrates the explicit parent connection, numbered slot selection/creation, manual progress draft and save, next-step calculation, and confirmed deletion; it rejects attempts to move to another learner with unsaved changes and prevents milestone regression or skipped classes. The staged sync accepts exactly one next milestone per explicit save: lesson, exam, or project. New slots start empty, the database rejects multi-step jumps, regressions and no-op writes, and generates each new revision itself. This does not verify quiz answers or actual mastery. Invalid drafts are rejected locally without a request. A rejected server write or uncertain outcome clears all account state and requires an explicit reconnect: no blind retry or merge. The host must disconnect the controller immediately on every logout, auth identity change or session invalidation. Export uses two matching lists and confirmed row revisions; the downloaded payload may contain numbered progress only, not UUIDs or account information. Files should be kept private and are not verified transcripts.

The controller does not boot, call Supabase, persist browser data, or upload any public preview activity on construction. The tests exercise synthetic records, independent learners, conflicts, late requests, explicit confirmation, read-only access after lapse and revision-consistent export. Integrating it into a real authenticated parent UI, actual consent verification and member entitlement, session-revocation checks and approved release remain required. No public page imports the staged controller.

## Sandbox session and billing integration (staging only)
The additive `docs/staging/academy-sandbox-billing-gate.sql` integrates the exact existing current-session and sandbox paid-period functions. It replaces the simulated Family entitlement for new slot creation/saves with verified, matched active *test* membership; approved parent permission remains a separate privileged requirement. Pending or processing closure requests stop learning writes. The authenticated owner can still review/export/delete after consent withdrawal, expiry or closure. All reads and mutations now require a current confirmed session; authorization remains owner-scoped. A revoked session cannot export or delete. No live subscription grants are inferred from sandbox data. The disposable test fixture uses the installed session and billing read function definitions; tests assert denial for refunded/ineligible state, revision mismatches, expiry, live/test mismatch, missing approval, account closure, revoked sessions, and access before activation. No runtime grants, live SQL, new child data, or consent verification are enabled. Server-verified quiz assessment, a real parent consent procedure, retention and a reviewed production activation remain launch requirements.
