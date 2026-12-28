# Money Reboot mobile release

The member apps are a test build. The web release is independently deployed. The provisional bundle ID and Android application ID are both `com.mymoneyreboot.app`. Check name and identifier availability before reserving them. Use only organization-owned signing assets and keep them out of git. No payment keys, Plaid credentials, staff passwords, store accounts or signing material belong in the public repository.

## Build and test

Use Node 24. From mobile, run the following in order.

```sh
npm ci --no-fund --no-audit --ignore-scripts
npm run prepare:platforms
npm test
```

Capacitor generates android and ios locally. The native source modifications, icons, splash assets, and build configuration come from the pinned dependencies, bundle.mjs and platforms.mjs. Rebuild from a clean checkout when changing any generated files. No live reload or remote editor download is used. The native build requests a fresh authenticated Supabase workspace grant without a release hash. Cloud document authorization, session and revision checks stay server-side. App members can use the plan, the Assistant for eligible tiers, manual payday estimates and Family Academy according to their current grant. Backup downloads stay on the web. A phone-local Sunday reminder is optional, contains generic copy and can be canceled while signed out.

For Android use JDK 21 and Android SDK 36. Run `./gradlew :app:bundleRelease` from mobile/android. The resulting unsigned AAB is a build check. It requires the owner's upload signature and Play App Signing for distribution. For iOS use Xcode, open mobile/ios/App/App.xcodeproj and use the App scheme. The GitHub workflow builds with no release signing keys and only boots a simulator with an empty profile. It never publishes to either store.

To exercise the mobile assets on a development machine with Playwright and Chromium, run `python -m http.server 8794 --bind 127.0.0.1 --directory mobile/www` from the repository root. In a second terminal at the same root run the following.

```sh
MONEY_REBOOT_BASE_URL=http://127.0.0.1:8794 PYTHONPATH=tests:mobile/tests python -m unittest -v \
  companion.Device.test_member_companion \
  companion.Device.test_founder_bank_access \
  companion.Device.test_reboot_assistant \
  companion.Device.test_reboot_tiers \
  companion.Device.test_manual_plan_isolated_from_beta_and_device
```

These tests use the built application with a simulated member, synthetic data and a mocked SDK. For device QA use an authorized, dedicated reviewer account with fictional data. Never attach customer, payment or real bank information to a review account. Test recovery via email in a browser, session expiry, foregrounding after an offline period, save on two devices, stale revisions, reminders on and off, account deletion, assistive technology, text scaling, keyboard and safe areas. Validate permission denial and account switching. Verify device-specific privacy disclosures and rescan all dependencies before release. Capture final store screenshots on supported devices.

## Publication decisions

- Establish the proper publisher before enrollment. [Apple guidelines](https://developer.apple.com/app-store/review/guidelines/) 3.2.1(viii) and 5.1.1(ix) cover money management and sensitive data. Ask [Apple Developer Support](https://developer.apple.com/contact/) how they classify a manual household budget planner, particularly for a sole proprietor. Apple lists an individual proprietor by personal legal name. A separate organization needs an eligible legal entity and identity verification. Do not represent Money Reboot as a bank.
- [Google Play's account types](https://support.google.com/googleplay/android-developer/answer/13634885) call for organization enrollment for financial services. Check eligibility and D-U-N-S requirements. Complete the [Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271), Data safety, age rating, audience and app access forms. The app is for adults managing their own plan. Family lessons are parent-guided. Verify this positioning matches the final listing.
- The builds provide existing-member access. They do not create accounts, accept payments or include Stripe checkout. [Google describes this as consumption-only](https://support.google.com/googleplay/android-developer/answer/10281818). Review Apple 3.1.3(b) and (f) before submission. Budgeting is outside the four categories listed in 3.1.3(f). Get the Apple billing route confirmed or implement StoreKit subscriptions and restoration. Design billing reconciliation and duplicate-subscription prevention before selling in either store. Existing web subscriptions should never trigger a mobile purchase. The current Stripe founding offer remains web only.
- Verify a working support route, [privacy and retention notice](https://mymoneyreboot.com/privacy.html), [deletion options](https://mymoneyreboot.com/privacy.html#privacy-choices), and the in-app Data & privacy flow. Verify actual deletion fulfillment and timelines. Report linked account email, user ID and saved financial plan information according to actual usage. Review hosting logs and all SDKs. Confirm the mobile-specific details on the hosted privacy page before release. Reminders are on-device only. Reboot AI does local budget calculations. Live banking is off.
- If store rules permit a new personal Play account, [closed testing](https://support.google.com/googleplay/android-developer/answer/14151465) requires at least 12 continuously opted-in testers for 14 days before applying for production access. Do not use this route to evade organization verification. Start with Play internal testing and TestFlight once enrolled and signed.

## Draft listing

**Money Reboot**
**Plan bills around payday**

Track purchases, check upcoming bills and compare family budget options.

Rent is due Thursday. Payday is Friday. See the bills that fall between now and your next check, then test what happens if you leave a little cash untouched.

Enter your income and purchases by hand, set spending limits and review each category as a share of your income. Save a plan to your account to pick up on another device. Set an optional Sunday reminder on your phone.

With eligible plans, ask Reboot AI to check a new monthly expense, compare two months or work out a savings target. It uses your entries. Family access includes parent-guided money lessons with fictional examples.

This app requires an existing Money Reboot account with active access. It uses manual entries. It does not connect to a bank, move money or pay bills. Estimates are for planning only.

Support is available at support@mymoneyreboot.com.
