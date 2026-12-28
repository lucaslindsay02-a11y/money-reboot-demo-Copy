#!/usr/bin/env python3
"""Money Reboot browser QA. No banking credentials, payments or real data.
Run against a locally served checkout or an explicitly authorized demo URL:
  python -m pip install playwright
  python -m playwright install chromium
  MONEY_REBOOT_BASE_URL=http://127.0.0.1:8765 python -m unittest -v tests.browser_smoke
The suite uses a fresh browser context for each test, so saved demo data is isolated.
"""
import os
import unittest

from playwright.sync_api import sync_playwright, expect

BASE_URL = os.environ.get("MONEY_REBOOT_BASE_URL", "http://127.0.0.1:8765")
CHROMIUM_PATH = os.environ.get("CHROMIUM_PATH")  # optional system installation


class MoneyRebootBrowserSmoke(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runtime = sync_playwright().start()
        launch = {"headless": True, "args": ["--no-sandbox"]}
        if CHROMIUM_PATH:
            launch["executable_path"] = CHROMIUM_PATH
        cls.browser = cls.runtime.chromium.launch(**launch)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.runtime.stop()

    def setUp(self):
        self.context = self.browser.new_context(
            viewport={"width": 1365, "height": 900}, locale="en-US",
            timezone_id="America/Chicago", accept_downloads=True
        )
        self.page = self.context.new_page()
        self.javascript_errors = []
        self.page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        self.page.goto(BASE_URL, wait_until="domcontentloaded", timeout=30000)
        self.page.locator("#nav").wait_for(timeout=15000)

    def tearDown(self):
        self.context.close()

    def assert_no_errors(self):
        self.assertEqual([], self.javascript_errors, "Uncaught browser JavaScript errors")

    def open_group(self, name):
        section = self.page.locator(f'#nav details[data-section="{name}"]')
        self.assertEqual(section.count(), 1, f"Missing {name} navigation group")
        if not section.evaluate("(e) => e.open"):
            section.locator("summary").click()
        expect(section).to_have_attribute("open", "")

    def test_01_brand_and_navigation(self):
        money = self.page.locator("#brand-home .brand-word-money")
        reboot = self.page.locator("#brand-home .brand-word-reboot")
        expect(money).to_be_visible()
        expect(reboot).to_be_visible()
        a = money.bounding_box()
        b = reboot.bounding_box()
        self.assertIsNotNone(a)
        self.assertIsNotNone(b)
        self.assertLess(abs(a["y"] - b["y"]), 9, "Logo should be one horizontal row")
        self.assertLess(a["x"], b["x"], "Money should precede reboot.")
        sections = self.page.locator('#nav details[data-section]')
        self.assertGreaterEqual(sections.count(), 3)
        self.open_group("planning")
        expect(self.page.locator("#nav .mr-paycheck-tab")).to_be_visible()
        expect(self.page.locator("#mr-pro-sidebar-card")).to_be_visible()
        expect(self.page.locator("#mr-pro-sidebar-card .pro-nav-button")).to_be_visible()
        self.assertEqual(0, self.page.locator("#nav .pro-nav-button").count(),
                         "Pro should be a footer card, not a top-level tab")
        self.assert_no_errors()

    def test_02_quick_expense_and_monthly_review(self):
        self.page.locator("#mr5-quick").click()
        expect(self.page.locator("#mr5-expense-dialog")).to_be_visible()
        self.page.locator("#mr5-amount").fill("42.75")
        self.page.locator("#mr5-description").fill("QA Sample Groceries")
        self.page.locator("#mr5-category").select_option("Food")
        self.page.locator("#mr5-date").fill("2026-12-10")
        self.page.locator('#mr5-expense-form button[type="submit"][value="save"]').click()
        expect(self.page.locator("#mr5-expense-dialog")).to_be_hidden()
        self.assertEqual(self.page.locator("#month").input_value(), "2026-12")
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        expect(self.page.locator("#transactions")).to_contain_text("QA Sample Groceries")
        self.page.locator("#nav .mr5-review-tab").click()
        expect(self.page.locator("#mr5-review")).to_be_visible()
        expect(self.page.locator("#mr5-expenses")).not_to_have_text("$0.00")
        self.assert_no_errors()

    def test_03_paycheck_planner_balances_and_navigation(self):
        self.open_group("planning")
        self.page.locator("#nav .mr-paycheck-tab").click()
        expect(self.page.locator("#mr-paycheck")).to_be_visible()
        self.page.locator("#mrp-date").fill("2026-12-13")
        self.page.locator("#mrp-next").fill("2026-12-27")
        self.page.locator("#mrp-pay").fill("2000")
        self.page.locator("#mrp-spend").fill("500")
        self.page.locator("#mrp-save").fill("250")
        self.page.locator("#mrp-debt").fill("100")
        expect(self.page.locator("#mrp-bills-total")).not_to_have_text("—")
        self.page.locator("#mrp-spend").fill("999999")
        expect(self.page.locator("#mrp-save-plan")).to_be_disabled()
        expect(self.page.locator("#mrp-shortfall")).to_be_visible()
        self.page.locator("#mrp-spend").fill("300")
        expect(self.page.locator("#mrp-save-plan")).to_be_enabled()
        self.page.locator("#mrp-save-plan").click()
        expect(self.page.locator("#mrp-status")).to_contain_text("saved locally")
        self.page.locator("#mr-pro-sidebar-card .pro-nav-button").click()
        expect(self.page.locator("#pro-command-center")).to_be_visible()
        expect(self.page.locator("#mr-paycheck")).to_be_hidden()
        self.assert_no_errors()

    def test_04_mobile_menu_accessibility(self):
        self.context.close()
        self.context = self.browser.new_context(
            viewport={"width": 390, "height": 844}, is_mobile=True,
            has_touch=True, locale="en-US", timezone_id="America/Chicago"
        )
        self.page = self.context.new_page()
        self.javascript_errors = []
        self.page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        self.page.goto(BASE_URL, wait_until="domcontentloaded", timeout=30000)
        button = self.page.locator("#mr-mobile-nav-toggle")
        expect(button).to_be_visible()
        expect(self.page.locator("#mr-pro-sidebar-card")).to_be_hidden()
        button.click()
        expect(self.page.locator("#mr-pro-sidebar-card")).to_be_visible()
        expect(button).to_have_attribute("aria-expanded", "true")
        group = self.page.locator('#nav details[data-section="planning"]')
        if not group.evaluate("(e) => e.open"):
            group.locator("summary").click()
        self.page.locator("#nav .mr-paycheck-tab").click()
        expect(button).to_have_attribute("aria-expanded", "false")
        expect(self.page.locator("#mr-paycheck")).to_be_visible()
        self.assert_no_errors()

    def test_11_sidebar_has_no_demo_workspace_or_sample_tools(self):
        # The sidebar is for navigation and the Plus footer card only.
        self.assertEqual(0, self.page.get_by_text("DEMO WORKSPACE", exact=True).count())
        self.assertEqual(0, self.page.locator("header #mr-sample-tools").count())
        self.assertEqual(0, self.page.locator('header button[onclick="demo()"]').count())
        expect(self.page.locator("#mr-pro-sidebar-card .mr-pro-card-title")).to_have_text("Money Reboot Plus")
        self.assert_no_errors()

    def test_12_my_money_is_fictional_planning_beta(self):
        # No account needed: this is static copy verification, not a credential test.
        heading = self.page.locator("#mr-cloud-dialog #mr-cloud-heading")
        expect(heading).to_have_text("Future Planner")
        self.assertIn("fictional", self.page.locator("#mr-cloud-dialog").text_content().lower())
        self.assertEqual(0, self.page.get_by_text("Private Workspace", exact=True).count())
        self.assert_no_errors()

    def test_13_rainbow_color_picker_persists_and_resets(self):
        # Theme controls must not require authentication or touch account data.
        colors = self.page.locator("main #mr-theme-open")
        expect(colors).to_be_visible()
        self.assertEqual("Customize app colors", colors.get_attribute("aria-label"))
        self.assertEqual(0, colors.locator(".mr-theme-trigger-label").count())
        self.assertEqual(1, colors.locator(".mr-theme-trigger-dot").count())
        self.assertTrue(self.page.evaluate("""() => {
            const actions = document.querySelector('#mr-top-account-actions');
            const button = document.querySelector('#mr-theme-open');
            const children = [...actions.children].filter(el => getComputedStyle(el).display !== 'none');
            return children.at(-1) === button && getComputedStyle(button).order === '99';
        }"""))
        original = self.page.evaluate("""() => {
            const css = selector => getComputedStyle(document.querySelector(selector));
            return {
                body: css('body').backgroundImage,
                sidebar: css('header').backgroundImage,
                panel: css('section').backgroundImage,
                darkBase: css('body').backgroundColor,
                logo: css('header #brand-home .brand-word-reboot').color,
                action: css('main button.primary').backgroundColor,
                pro: css('#mr-pro-sidebar-card .pro-nav-button').backgroundColor,
                login: css('#mr-account-open').backgroundColor,
                picker: css('#mr-theme-dialog .mr-theme-kicker').color,
                rainbow: css('#mr-theme-wheel').backgroundImage
            };
        }""")
        colors.click()
        dialog = self.page.locator("#mr-theme-dialog")
        expect(dialog).to_be_visible()
        expect(dialog.locator("#mr-theme-wheel")).to_be_visible()
        dialog.locator('#mr-theme-presets button[data-color="#4c9dff"]').click()
        expect(dialog.locator("#mr-theme-hex")).to_have_text("#4C9DFF")
        self.page.wait_for_function(
            "document.documentElement.classList.contains('mr-theme-custom')"
        )
        self.assertEqual("#4c9dff", self.page.evaluate(
            "() => localStorage.getItem('mr-accent-color-v1')"
        ))
        # The Plus navigation button animates background-color for 160 ms.
        # Wait for its computed value to change instead of inspecting the
        # very first transition frame (which still reports original green).
        self.page.wait_for_function(
            """original => {
                const button = document.querySelector('#mr-pro-sidebar-card .pro-nav-button');
                return button && getComputedStyle(button).backgroundColor !== original;
            }""",
            arg=original["pro"], timeout=4000
        )
        updated = self.page.evaluate("""() => {
            const css = selector => getComputedStyle(document.querySelector(selector));
            return {
                body: css('body').backgroundImage,
                sidebar: css('header').backgroundImage,
                panel: css('section').backgroundImage,
                darkBase: css('body').backgroundColor,
                logo: css('header #brand-home .brand-word-reboot').color,
                action: css('main button.primary').backgroundColor,
                pro: css('#mr-pro-sidebar-card .pro-nav-button').backgroundColor,
                login: css('#mr-account-open').backgroundColor,
                picker: css('#mr-theme-dialog .mr-theme-kicker').color,
                rainbow: css('#mr-theme-wheel').backgroundImage
            };
        }""")
        # ALL original emerald shades should recolor, including tinted
        # surfaces. Their brightness stays dark, and the wheel stays rainbow.
        for key in ("body", "sidebar", "panel", "logo", "action", "pro", "login", "picker"):
            self.assertNotEqual(original[key], updated[key], key)
        self.assertEqual(original["rainbow"], updated["rainbow"])
        self.assertNotEqual(original["darkBase"], updated["darkBase"])
        import re
        rgb = [int(v) for v in re.findall(r"\d+", updated["darkBase"])[:3]]
        self.assertTrue(rgb and max(rgb) < 80,
                        "Accent customization must not brighten the dark canvas")
        dialog.locator("#mr-theme-close").click()
        self.page.reload(wait_until="domcontentloaded")
        expect(self.page.locator("main #mr-theme-open")).to_be_visible()
        self.page.wait_for_function(
            "document.documentElement.style.getPropertyValue('--mr-theme-picked').trim() === '#4c9dff'"
        )
        self.page.locator("#mr-theme-open").click()
        dialog = self.page.locator("#mr-theme-dialog")
        dialog.locator("#mr-theme-reset").click()
        expect(dialog.locator("#mr-theme-hex")).to_have_text("#25E39A")
        self.page.wait_for_function(
            "!document.documentElement.classList.contains('mr-theme-custom')"
        )
        self.assertIsNone(self.page.evaluate(
            "() => localStorage.getItem('mr-accent-color-v1')"
        ))
        self.assert_no_errors()

    def test_08_pro_footer_navigation_and_view_switching(self):
        self.open_group("planning")
        self.page.locator("#nav .mr-paycheck-tab").click()
        expect(self.page.locator("#mr-paycheck")).to_be_visible()
        expect(self.page.locator("#mr-pro-sidebar-card .mr-pro-card-title")).to_have_text("Money Reboot Plus")
        pro = self.page.locator("#mr-pro-sidebar-card .pro-nav-button")
        expect(pro).to_contain_text("Explore Plus")
        pro.click()
        expect(self.page.locator("#pro-command-center")).to_be_visible()
        expect(self.page.locator("main > h1")).to_have_text("Money Reboot Plus")
        expect(self.page.locator(".mr-plus-price")).to_contain_text("PLANNED MONTHLY PRICES")
        expect(self.page.locator("#mr-paycheck")).to_be_hidden()
        expect(pro).to_have_attribute("aria-current", "page")
        self.page.locator("#nav .mr5-review-tab").click()
        expect(self.page.locator("#mr5-review")).to_be_visible()
        expect(self.page.locator("#pro-command-center")).to_be_hidden()
        pro.click()
        expect(self.page.locator("#pro-command-center")).to_be_visible()
        expect(self.page.locator("#mr5-review")).to_be_hidden()
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        expect(self.page.locator("#pro-command-center")).to_be_hidden()
        self.assert_no_errors()

    def test_14_plus_shows_read_only_comparison_without_a_subscription(self):
        plus = self.page.locator("#mr-pro-sidebar-card .pro-nav-button")
        expect(plus).to_be_visible()
        plus.click()
        page = self.page.locator("#pro-command-center")
        expect(page).to_be_visible()
        expect(page.locator("#mr-plus-basic-title")).to_have_text("Money Reboot Basic")
        expect(page.locator("#mr-plus-premium-title")).to_contain_text("Your Plus upgrades")
        expect(page.locator(".mr-plus-price-tier").first).to_contain_text("$6.99")
        expect(page.locator(".mr-plus-price-tier-featured")).to_contain_text("$11.99")
        expect(page).to_contain_text("Stripe Tax")
        expect(page).to_contain_text("Subscriptions coming soon")
        expect(page).to_contain_text("What Plus adds to Basic")
        # Public visitors can compare plans, but can't run premium features.
        # Sandbox checkout mounts five test buttons but they are deliberately
        # hidden until the visitor signs in and the server approves TEST mode.
        # Count interactive controls that are visible, not dormant DOM nodes.
        self.assertEqual(0, page.locator("button:visible, input:visible, select:visible, textarea:visible, form:visible").count())
        self.assertEqual(5, page.locator("#mr-billing-test-panel .mr-billing-test-controls > button[hidden]").count())
        self.assertEqual(0, page.locator("#pro-forecast-graph, #pro-scenario-amount").count())
        self.assertEqual(0, self.page.locator("#mr-reboot-ai").count())
        self.assertEqual(0, self.page.locator("script[src*='reboot-ai.js']").count())
        self.assertTrue(self.page.locator("main").evaluate(
            "(el) => el.classList.contains('mr-plus-marketing-open')"
        ))
        expect(self.page.locator("#metrics")).to_be_hidden()
        expect(self.page.locator("main > button[onclick*='exportData']")).to_be_hidden()
        # All the original non-premium navigation still works.
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        expect(page).to_be_hidden()
        expect(self.page.locator("#transactions")).to_be_visible()
        self.assert_no_errors()

    def test_15_plus_status_fails_closed_for_signed_out_visitors(self):
        # Plus status is informational; signed-out users never unlock a tool.
        self.page.locator("#mr-pro-sidebar-card .pro-nav-button").click()
        status = self.page.locator("#mr-plus-membership")
        expect(status).to_be_visible()
        expect(status).not_to_have_text("")
        self.assertNotIn("verified Plus membership record", status.inner_text())
        # Hidden sandbox controls must stay inaccessible to signed-out users.
        self.assertEqual(0, self.page.locator("#pro-command-center button:visible, #pro-command-center input:visible").count())
        self.assertEqual(5, self.page.locator("#mr-billing-test-panel .mr-billing-test-controls > button[hidden]").count())
        expect(self.page.locator("#mr-billing-test-panel .mr-renewal-panel")).to_be_hidden()
        self.assertEqual(0, self.page.locator("#mr-reboot-ai").count())
        self.assert_no_errors()

    def test_09_account_controls_top_right_not_sidebar(self):
        # No authentication required: check the structural layout for signed-out users.
        bar = self.page.locator("main > #mr-top-account-bar")
        expect(bar).to_be_visible()
        login = bar.locator("#mr-account-open")
        expect(login).to_be_visible()
        self.assertEqual(0, self.page.locator("header #mr-account-menu").count())
        self.assertEqual(0, self.page.locator("header #mr-cloud-toolbar").count())
        self.page.locator("#mr-cloud-toolbar").wait_for(state="attached", timeout=12000)
        expect(self.page.locator("#mr-cloud-toolbar")).to_be_hidden()
        bar_box = bar.bounding_box()
        button_box = login.bounding_box()
        self.assertIsNotNone(bar_box)
        self.assertIsNotNone(button_box)
        self.assertGreater(button_box["x"], bar_box["x"] + bar_box["width"] * .4)
        self.assert_no_errors()

    def test_10_account_controls_on_mobile_main_content(self):
        self.context.close()
        self.context = self.browser.new_context(
            viewport={"width": 390, "height": 844}, is_mobile=True,
            has_touch=True, locale="en-US", timezone_id="America/Chicago"
        )
        self.page = self.context.new_page()
        self.javascript_errors = []
        self.page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        self.page.goto(BASE_URL, wait_until="domcontentloaded", timeout=30000)
        login = self.page.locator("main #mr-top-account-bar #mr-account-open")
        expect(login).to_be_visible()
        expect(self.page.locator("#mr-mobile-nav-toggle")).to_be_visible()
        self.assertEqual(0, self.page.locator("header #mr-account-menu").count())
        self.assert_no_errors()

    def test_06_account_dialog_and_recovery_controls(self):
        # UI-only: do NOT submit credentials or create accounts in this smoke test.
        login = self.page.locator("#mr-account-open")
        expect(login).to_be_visible()
        expect(self.page.locator("#mr-account-privacy-open")).to_be_hidden()
        login.click()
        dialog = self.page.locator("#mr-account-dialog")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("Signup and recovery emails are currently limited to approved testers.")
        expect(dialog).to_contain_text("Use fictional financial information only")
        self.page.locator('#mr-account-tabs [data-mode="signup"]').click()
        expect(self.page.locator("#mr-account-confirm")).to_be_visible()
        expect(self.page.locator("#mr-account-password-hint")).to_contain_text("at least 15 characters")
        expect(self.page.locator("#mr-account-password-hint")).to_be_visible()
        expect(self.page.locator("#mr-account-input-password")).to_have_attribute("minlength", "15")
        expect(self.page.locator("#mr-account-forgot")).to_be_hidden()
        secret = self.page.locator("#mr-account-input-password")
        confirm = self.page.locator("#mr-account-confirm")
        toggle = self.page.locator("#mr-account-toggle")
        secret.fill("fictional-test-password")
        confirm.fill("fictional-test-password")
        toggle.click()
        expect(secret).to_have_attribute("type", "text")
        self.page.keyboard.press("Escape")
        expect(dialog).to_be_hidden()
        login.click()
        expect(secret).to_have_value("")
        expect(secret).to_have_attribute("type", "password")
        self.page.locator('#mr-account-tabs [data-mode="signup"]').click()
        expect(confirm).to_have_value("")
        secret.fill("fictional-mode-switch")
        confirm.fill("fictional-mode-switch")
        self.page.locator('#mr-account-tabs [data-mode="login"]').click()
        expect(secret).to_have_value("")
        expect(confirm).to_have_value("")
        expect(secret).to_have_attribute("minlength", "1")
        expect(self.page.locator("#mr-account-password-hint")).to_be_hidden()
        self.page.locator("#mr-account-forgot").click()
        expect(self.page.locator("#mr-account-input-password")).to_be_hidden()
        expect(self.page.locator("#mr-account-back")).to_be_visible()
        self.page.locator("#mr-account-close").click()
        expect(dialog).to_be_hidden()
        self.assert_no_errors()

    def test_06b_recovery_isolated_and_cancelled(self):
        # Deterministic browser integration with a fictional recovery session;
        # the fake SDK never contacts an external account or sends email.
        self.context.close()
        self.context = self.browser.new_context(viewport={"width": 1365, "height": 900})
        self.page = self.context.new_page()
        self.javascript_errors = []
        self.page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        mock = """window.supabase={createClient(){
          let session={user:{id:"synthetic-recovery-user",email:"qa@example.invalid"},access_token:"header."+btoa(JSON.stringify({sub:"synthetic-recovery-user",session_id:"synthetic-recovery-session"}))+".sig"};
          let listener;
          window.qaRecovery={signouts:0,updates:0,reads:0,failSignout:true};
          return {auth:{
            onAuthStateChange(fn){listener=fn;setTimeout(()=>fn("PASSWORD_RECOVERY",session),0);},
            async getSession(){return {data:{session}};},
            async getUser(token){window.qaRecovery.reads++;return {data:{user:token===session?.access_token?session.user:null}};},
            async signOut(){window.qaRecovery.signouts++;if(window.qaRecovery.failSignout)return {error:{message:"synthetic failure"}};session=null;listener("SIGNED_OUT",null);return {};},
            async updateUser(){throw Error("Expected token-bound password update");}
          },from(){window.qaRecovery.reads++;throw Error("Account read during recovery");}};
        }};"""
        self.context.route("**/supabase-js@*/dist/umd/supabase.min.js",
                           lambda route: route.fulfill(status=200, content_type="application/javascript", body=mock))
        def mock_password_update(route):
            if route.request.method == "OPTIONS":
                route.fulfill(status=204, headers={"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey,authorization,content-type", "Access-Control-Allow-Methods": "PUT,OPTIONS"})
                return
            self.assertEqual(route.request.method, "PUT")
            self.assertTrue(route.request.headers.get("authorization", "").startswith("Bearer header."))
            self.page.evaluate("window.qaRecovery.updates++")
            route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body='{"id":"synthetic-recovery-user"}')
        self.context.route("https://abgkkvkcslezrmbqxbht.supabase.co/auth/v1/user", mock_password_update)
        self.page.goto(BASE_URL + "/#type=recovery", wait_until="domcontentloaded")
        dialog = self.page.locator("#mr-account-dialog")
        expect(dialog).to_be_visible()
        expect(self.page.locator("#mr-account-title")).to_have_text("Set a new password.")
        expect(self.page.locator("#mr-account-email")).to_be_hidden()
        expect(self.page.locator("#mr-account-privacy-open")).to_be_hidden()
        expect(self.page.locator("#mr-cloud-toolbar")).to_be_hidden()
        self.assertTrue(self.page.evaluate("window.moneyRebootRecoveryPending()"))
        # A failed cancellation must keep the recovery session isolated.
        self.page.keyboard.press("Escape")
        expect(self.page.locator("#mr-account-message")).to_contain_text("Could not end the recovery session")
        expect(dialog).to_be_visible()
        self.assertEqual(self.page.evaluate("window.qaRecovery.reads"), 0)
        self.page.evaluate("window.qaRecovery.failSignout=false")
        self.page.locator("#mr-account-back").click()
        expect(dialog).to_be_hidden()
        self.assertFalse(self.page.evaluate("window.moneyRebootRecoveryPending()"))
        self.assertEqual(self.page.evaluate("window.qaRecovery.signouts"), 2)
        self.assertEqual(self.page.evaluate("window.qaRecovery.updates"), 0)
        self.assert_no_errors()

        # Visit a new synthetic recovery link and complete password update;
        # successful reset must end recovery before normal login is exposed.
        self.page.reload(wait_until="domcontentloaded")
        expect(dialog).to_be_visible()
        self.page.evaluate("window.qaRecovery.failSignout=false")
        self.page.locator("#mr-account-input-password").fill("too-short")
        self.page.locator("#mr-account-confirm").fill("too-short")
        self.page.locator("#mr-account-submit").click()
        expect(self.page.locator("#mr-account-message")).to_contain_text("at least 15")
        self.assertEqual(self.page.evaluate("window.qaRecovery.updates"), 0)
        self.page.locator("#mr-account-input-password").fill("fictional-reset-password")
        self.page.locator("#mr-account-confirm").fill("fictional-reset-password")
        self.page.locator("#mr-account-submit").click()
        expect(self.page.locator("#mr-account-title")).to_have_text("Welcome back.")
        expect(self.page.locator("#mr-account-message")).to_contain_text("Password updated successfully")
        self.assertFalse(self.page.evaluate("window.moneyRebootRecoveryPending()"))
        self.assertEqual(self.page.evaluate("window.qaRecovery.updates"), 1)
        self.assertEqual(self.page.evaluate("window.qaRecovery.signouts"), 1)
        expect(self.page.locator("#mr-cloud-toolbar")).to_be_hidden()
        self.assert_no_errors()

    def test_06c_preview_privacy_notice(self):
        self.page.goto(BASE_URL + "/welcome.html", wait_until="domcontentloaded")
        self.page.locator('footer a[href="preview-privacy.html"]').click()
        expect(self.page.locator("h1")).to_have_text("Data & privacy in our beta")
        expect(self.page.locator(".note")).to_contain_text("Fictional information only")
        expect(self.page.locator("main")).to_contain_text("A request is not confirmation")
        expect(self.page.locator('main a[href="privacy.html"]')).to_have_text("member privacy notice")
        expect(self.page.locator('main a[href="terms.html"]')).to_have_text("subscription terms")
        self.page.locator('footer a[href="welcome.html"]').click()
        expect(self.page.locator("h1")).to_have_text("Give your money a fresh start.")
        self.assert_no_errors()

    def test_07_cloud_is_opt_in_and_hidden_when_signed_out(self):
        # Privacy check: a fresh signed-out browser starts with no active cloud workspace.
        self.page.locator("#mr-cloud-toolbar").wait_for(state="attached", timeout=12000)
        expect(self.page.locator("#mr-cloud-toolbar")).to_be_hidden()
        assert self.page.evaluate("Boolean(window.moneyRebootCloud && window.moneyRebootApp)")
        assert self.page.evaluate("window.moneyRebootCloud.isActive() === false")
        expect(self.page.locator(".mr-demo-banner")).to_contain_text("Demo")
        self.assert_no_errors()

    def test_05_backup_download_and_demo_notice(self):
        expect(self.page.locator(".mr-demo-banner")).to_contain_text("Demo")
        with self.page.expect_download() as download_info:
            self.page.locator('button[onclick="exportData()"]').click()
        download = download_info.value
        self.assertTrue(download.suggested_filename.endswith(".json"))
        self.assert_no_errors()


    def test_16_debt_apr_is_escaped_when_rendering_untrusted_demo_payload(self):
        # A copied or cloud-loaded fictional plan must not execute markup from
        # its fields. HTML escaping is defense in depth beyond backup validation.
        self.page.evaluate("""() => {
            const plan = window.moneyRebootApp.snapshot();
            plan.debt = [{
                name: "Fictional credit card",
                balance: 100,
                apr: '<img src="bad-qa-url" onerror="window.__mr_injected = true">'
            }];
            window.moneyRebootApp.replaceDocument(plan);
        }""")
        self.assertEqual(0, self.page.locator("#debts img").count())
        expect(self.page.locator("#debts")).to_contain_text("<img")
        self.assertFalse(self.page.evaluate("Boolean(window.__mr_injected)"))
        self.assert_no_errors()



    def test_17_public_landing_pricing_and_demo_disclosures(self):
        self.page.goto(BASE_URL.rstrip("/") + "/welcome.html", wait_until="domcontentloaded")
        expect(self.page.get_by_role("heading", level=1)).to_have_text("Give your money a fresh start.")
        expect(self.page.locator("main")).to_contain_text("$6.99")
        expect(self.page.locator("main")).to_contain_text("$11.99")
        offer=self.page.locator("#founding")
        for disclosure in ["First 100 paying families", "$2.99", "$35.88 over 12 months", "Billing ends after 12 monthly payments.", "A trial doesn’t reserve a place."]:
            expect(offer).to_contain_text(disclosure)
        expect(self.page.locator("main")).to_contain_text("You pay only if you subscribe.")
        self.assertEqual(0, self.page.locator("form, input").count())
        expect(self.page.get_by_role("link", name="Explore Academy")).to_have_attribute("href", "index.html?preview=academy")
        expect(self.page.locator('meta[property="og:image"]')).to_have_attribute("content", "https://mymoneyreboot.com/brand/social-preview.jpg")
        expect(self.page.locator(".sample")).to_contain_text("$700")
        self.page.wait_for_function("document.querySelector('.logo img').naturalWidth > 0")
        self.page.set_viewport_size({"width": 375, "height": 812})
        self.assertTrue(self.page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        expect(self.page.get_by_role("link", name="Explore the free demo")).to_be_visible()
        expect(self.page.get_by_role("link", name="Explore Academy")).to_be_visible()
        self.page.set_viewport_size({"width": 1365, "height": 900})
        self.page.get_by_role("link", name="Explore the free demo").click()
        expect(self.page.get_by_role("heading", name="Your money. In focus.")).to_be_visible()
        expect(self.page.locator("#nav")).to_be_visible()
        self.assert_no_errors()


    def test_38_public_preview_journeys_preserve_data(self):
        original = self.page.evaluate("window.moneyRebootApp.snapshot()")
        self.page.goto(BASE_URL + "/welcome.html")
        self.page.get_by_role("link", name="View sample budget").click()
        expect(self.page.locator("#ess-setup-page")).to_be_visible()
        self.assertEqual(original, self.page.evaluate("window.moneyRebootApp.snapshot()"))
        self.page.locator('#ess-onboarding-form [name="income"]').fill("3200.25")
        self.page.locator("#ess-next").click()
        self.page.locator('#ess-onboarding-form [name="housing"]').fill("1450.25")
        self.page.locator("#ess-next").click()
        expect(self.page.locator("#ess-setup-review")).to_contain_text("$3,200.25")
        # Canceling the confirmation must leave all existing entries unchanged.
        dialogs=[]
        def dismiss_setup(dialog):
            dialogs.append(dialog.message)
            dialog.dismiss()
        self.page.once("dialog", dismiss_setup)
        self.page.locator("#ess-finish").click()
        self.assertEqual(1, len(dialogs))
        self.assertIn("Replace all current browser demo data", dialogs[0])
        self.assertEqual(original, self.page.evaluate("window.moneyRebootApp.snapshot()"))
        # Simulate private planner ownership without creating real accounts or data.
        self.page.wait_for_function("typeof window.moneyRebootCloud?.isActive === 'function'")
        self.page.evaluate("window.moneyRebootCloud = {isActive:()=>true}")
        self.page.locator("#ess-finish").click()
        expect(self.page.locator("#ess-setup-status")).to_contain_text("cannot replace a private plan")
        self.assertEqual(original, self.page.evaluate("window.moneyRebootApp.snapshot()"))
        self.page.evaluate("window.moneyRebootCloud = {isActive:()=>false}")
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator("#ess-finish").click()
        expect(self.page.locator("#metrics")).to_be_visible()
        self.assertEqual(3200.25, self.page.evaluate("window.moneyRebootApp.snapshot().tx[0].amount"))
        self.page.goto(BASE_URL + "/welcome.html")
        self.page.get_by_role("link", name="View sample paycheck").click()
        expect(self.page.locator("#mr-paycheck")).to_be_visible()
        self.page.goto(BASE_URL + "/welcome.html")
        self.page.get_by_role("link", name="Compare Plus features").click()
        expect(self.page.locator("#mr-plus-headline")).to_be_visible()
        self.page.goto(BASE_URL + "/index.html?preview=unknown")
        expect(self.page.locator("#metrics")).to_be_visible()
        self.page.goto(BASE_URL + "/index.html?preview=budget&preview=plus")
        expect(self.page.locator("#metrics")).to_be_visible()
        self.assert_no_errors()

    def restore_academy_prerequisites(self, target):
        # Exercise real import UI with synthetic completed prerequisites, not a production bypass.
        import json
        payload=self.page.evaluate("""target => {
          const ordered=[{id:"money",units:[{},{}]},{id:"saving",units:[{},{}]},{id:"banking",units:[{},{}]},{id:"decisions",units:[{},{}]},...window.MoneyRebootAcademyCurriculum];
          const index=ordered.findIndex(c=>c.id===target);
          if(index<0)throw Error("Unknown test course");
          return {version:1,courses:Object.fromEntries(ordered.slice(0,index).map(c=>[c.id,{lessons:c.units.length,exam:true,project:true}]))};
        }""",target)
        self.page.locator("#open-parent-report").click()
        self.page.locator("#restore-progress-file").set_input_files({"name":"prerequisites.json","mimeType":"application/json","buffer":json.dumps(payload).encode()})
        expect(self.page.locator("#confirm-progress-restore")).to_be_enabled()
        self.page.locator("#confirm-progress-restore").click()
        self.page.locator("#report-back").click()
        return sum(c["lessons"]*40+20 for c in payload["courses"].values())

    def test_37_payday_checklist_is_linked_and_safe(self):
        self.context.close()
        self.context = self.browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True, locale="en-US", timezone_id="America/Chicago")
        self.page = self.context.new_page()
        self.javascript_errors = []
        self.page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        self.page.goto(BASE_URL.rstrip("/") + "/welcome.html", wait_until="load")
        self.page.get_by_role("link", name="Free payday budget checklist").click()
        expect(self.page.get_by_role("heading", level=1)).to_have_text("Payday budget checklist")
        self.assertEqual(self.page.locator("ol.checklist li").count(), 5)
        expect(self.page.locator('[aria-labelledby="worked"] .example .total')).to_contain_text("$200")
        expect(self.page.locator("#worksheet")).to_have_text("Make your next payday plan")
        self.assertEqual(6, self.page.locator('[aria-labelledby="worksheet"] dd').count())
        expect(self.page.locator("main")).to_contain_text("Do not enter real financial information.")
        self.assertEqual(self.page.locator("form, input, script").count(), 0)
        expect(self.page.locator('link[rel="canonical"]')).to_have_attribute("href", "https://mymoneyreboot.com/payday-checklist.html")
        self.assertTrue(self.page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        expect(self.page.get_by_role("link", name="Explore the free demo")).to_be_visible()
        self.page.get_by_role("link", name="Explore the free demo").click()
        self.page.wait_for_load_state("load")
        expect(self.page.locator("#mr-paycheck")).to_be_visible()
        menu = self.page.locator("#mr-mobile-nav-toggle")
        expect(menu).to_have_attribute("aria-expanded", "false")
        menu.click()
        expect(menu).to_have_attribute("aria-expanded", "true")
        expect(self.page.locator("#nav")).to_be_visible()
        self.assert_no_errors()

    def test_18_academy_course_catalog_and_banking_class(self):
        preview = self.page.locator("#mr-family-learning-link")
        expect(preview).to_be_visible()
        self.assertEqual("family-learning.html", preview.get_attribute("href"))
        stored_before = self.page.evaluate("() => JSON.stringify(localStorage)")
        preview.click()
        expect(self.page.get_by_role("heading", level=1)).to_contain_text("one class at a time")
        expect(self.page.locator("#course-grid .course")).to_have_count(41)
        # Banking cannot be used freely from the catalog; enter its class first.
        self.assertEqual(0, self.page.locator("#save").count())
        base_points=self.restore_academy_prerequisites("banking")
        self.page.locator("#course-grid .course").nth(2).get_by_role("button", name="Enter class").click()
        expect(self.page.locator("#classroom-title")).to_have_text("Banking 101")
        expect(self.page.locator("#quiz-choices .choice")).to_have_count(3)
        # Pass lesson 1; it is the only path into the simulated transfer exercise.
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        expect(self.page.locator("#checking")).to_have_text("$60.00")
        expect(self.page.locator("#savings")).to_have_text("$20.00")
        # Knowledge check is gated on actually completing the practice transfer.
        self.page.locator('#quiz-choices button[data-choice="2"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#lesson-feedback")).to_contain_text("First complete")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        self.page.locator("#save").click()
        expect(self.page.locator("#checking")).to_have_text("$50.00")
        expect(self.page.locator("#savings")).to_have_text("$30.00")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+80))
        expect(self.page.locator("#final-exam")).to_be_visible()
        # Can't graduate without answering the final exam.
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#exam-feedback")).to_contain_text("all three")
        for i, choice in enumerate((0, 2, 1)):
            self.page.locator(f'input[name="academy-exam-{i}"][value="{choice}"]').check()
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+100))
        expect(self.page.locator("#class-project")).to_be_visible()
        expect(self.page.locator("#academy-certificate")).to_have_count(0)
        self.page.locator("#confirm-project").click()
        expect(self.page.locator("#course-content")).to_contain_text("COURSE COMPLETED")
        expect(self.page.locator("#academy-certificate")).to_contain_text("Certificate of Course Completion")
        self.page.get_by_role("button", name="Choose another course").click()
        expect(self.page.locator("#catalog")).to_be_visible()
        expect(self.page.locator("#course-count")).to_have_text("3 of 41 courses completed")
        self.assertEqual(stored_before, self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.assertEqual(0, self.page.locator('input[type="email"],input[type="password"],form').count())
        self.assert_no_errors()

    def test_19_academy_progress_requires_pass_and_resets_on_reload(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        stored_before = self.page.evaluate("() => JSON.stringify(localStorage)")
        expect(self.page.locator("#academy-points")).to_have_text("0")
        self.assertEqual(0, self.page.locator("#academy-milestones .earned").count())
        self.page.locator("#course-grid .course").first.get_by_role("button", name="Enter class").click()
        # Wrong answers do not grant points or advance lessons.
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text("0")
        expect(self.page.locator("#course-content")).to_contain_text("Needs and wants")
        expect(self.page.locator("#lesson-question")).to_contain_text("School lunch costs $12")
        expect(self.page.locator("#lesson-feedback")).not_to_contain_text("after covering it")
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text("40")
        expect(self.page.locator("#academy-milestones .earned")).to_have_count(1)
        expect(self.page.locator("#lesson-recap")).to_contain_text("$8 remains")
        expect(self.page.locator("#lesson-question")).to_contain_text("receive $42")
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text("80")
        expect(self.page.locator("#final-exam")).to_be_visible()
        # Submit a failing score, then improve and pass on the second attempt.
        for i in range(3):
            self.page.locator(f'input[name="academy-exam-{i}"][value="2"]').check()
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#exam-feedback")).to_contain_text("try again")
        expect(self.page.locator("#academy-points")).to_have_text("80")
        for i, choice in enumerate((1, 1, 0)):
            self.page.locator(f'input[name="academy-exam-{i}"][value="{choice}"]').check()
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#academy-points")).to_have_text("100")
        expect(self.page.locator("#class-project")).to_be_visible()
        expect(self.page.locator("#academy-certificate")).to_have_count(0)
        self.page.locator("#confirm-project").click()
        expect(self.page.locator("#course-content")).to_contain_text("COURSE COMPLETED")
        self.page.locator("#return-catalog").click()
        self.page.locator("#course-grid .course").first.get_by_role("button", name="Review course").click()
        expect(self.page.locator("#academy-points")).to_have_text("100")
        self.assertEqual(0, self.page.locator("#submit-lesson").count())
        self.assertEqual(0, self.page.locator("#submit-exam").count())
        self.assertEqual(stored_before, self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.page.reload(wait_until="domcontentloaded")
        expect(self.page.locator("#academy-points")).to_have_text("0")
        expect(self.page.locator("#course-grid .course").first.get_by_role("button")).to_have_text("Enter class")
        self.assert_no_errors()


    def test_20_academy_large_catalog_filters_and_new_course_progress(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        expect(self.page.locator("#catalog-results")).to_contain_text("41 courses")
        expect(self.page.locator("#course-grid .course")).to_have_count(41)
        expect(self.page.locator("#path-filter option")).to_have_count(10)
        self.page.locator("#path-filter").select_option("Earning")
        expect(self.page.locator("#course-grid .course")).to_have_count(4)
        self.page.locator("#course-search").fill("Jobs and Paychecks")
        expect(self.page.locator("#course-grid .course")).to_have_count(1)
        expect(self.page.locator("#course-grid .course")).to_contain_text("Jobs and Paychecks")
        self.page.locator("#course-search").fill("")
        self.page.locator("#path-filter").select_option("Foundations")
        expect(self.page.locator("#course-grid .course")).to_have_count(6)
        # Open a newly added 3-lesson class and pass each lesson to reach its exam.
        base_points=self.restore_academy_prerequisites("money-math")
        self.page.locator("#course-search").fill("Money Math Workshop")
        self.page.locator("#course-grid .course").first.get_by_role("button", name="Enter class").click()
        expect(self.page.locator("#classroom-title")).to_have_text("Money Math Workshop")
        expect(self.page.locator("#course-content")).to_contain_text("Lesson 1 of 3")
        for option in (0, 1, 2):
            self.page.locator(f'#quiz-choices button[data-choice="{option}"]').click()
            self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+120))
        expect(self.page.locator("#final-exam")).to_be_visible()
        expect(self.page.locator("#final-exam")).to_contain_text("A fictional wallet has $63.")
        expect(self.page.locator("#academy-exam-number-0")).to_be_visible()
        expect(self.page.locator("#academy-exam-number-1")).to_be_visible()
        self.page.locator("#academy-exam-number-0").fill("34")
        self.page.locator("#academy-exam-number-1").fill("36")
        self.page.locator('input[name="academy-exam-2"][value="1"]').check()
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#exam-feedback")).to_contain_text("2 of 3 correctly")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+120))
        expect(self.page.locator("#class-project")).to_have_count(0)
        self.page.locator("#academy-exam-number-0").fill("invalid")
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#exam-feedback")).to_contain_text("valid numeric")
        self.page.locator("#academy-exam-number-0").fill("$35.00")
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+140))
        expect(self.page.locator("#class-project")).to_be_visible()
        self.page.locator("#confirm-project").click()
        expect(self.page.locator("#academy-certificate")).to_contain_text("Money Math Workshop")
        self.assertEqual(0, self.page.locator("form").count())
        self.assert_no_errors()


    def test_21_academy_projects_exist_for_all_courses(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        inventory=self.page.evaluate("""() => {
            const original=["money","saving","banking","decisions"];
            const expanded=window.MoneyRebootAcademyCurriculum||[];
            const projects=window.MoneyRebootAcademyProjects||{};
            const keys=[...original,...expanded.map(c=>c.id)];
            return {
              courseCount:keys.length,
              uniqueCount:new Set(keys).size,
              allProjects:keys.every(id=>Array.isArray(projects[id])&&projects[id][2].length>=3),
              lessonCount:8+expanded.reduce((n,c)=>n+c.units.length,0)
            };
        }""")
        self.assertEqual(41,inventory["courseCount"])
        self.assertEqual(41,inventory["uniqueCount"])
        self.assertTrue(inventory["allProjects"])
        self.assertEqual(119,inventory["lessonCount"])
        self.assert_no_errors()



    def test_22_academy_independent_assessments(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        inventory=self.page.evaluate("""() => {
            const courses=window.MoneyRebootAcademyCurriculum||[];
            const assessments=window.MoneyRebootAcademyAssessments||{};
            const questions=Object.values(assessments).flat();
            const lessonQuestions=new Set(courses.flatMap(c=>c.units.map(u=>u.question)));
            return {
                count:Object.keys(assessments).length,
                questions:questions.length,
                unique:new Set(questions.map(q=>q.question)).size,
                valid:courses.every(c=>Array.isArray(assessments[c.id])&&assessments[c.id].length===3&&assessments[c.id].every(q=>typeof q.question==="string"&&!lessonQuestions.has(q.question)&&q.options.length===3&&new Set(q.options).size===3&&Number.isInteger(q.correct)&&q.correct>=0&&q.correct<3)),
                answerPositions:new Set(questions.map(q=>q.correct)).size
            };
        }""")
        self.assertEqual(37,inventory["count"])
        self.assertEqual(111,inventory["questions"])
        self.assertEqual(111,inventory["unique"])
        self.assertTrue(inventory["valid"])
        self.assertEqual(3,inventory["answerPositions"])
        self.assert_no_errors()



    def test_23_academy_independence_budget_and_emergency(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        self.page.locator("#independence-lab-link").click()
        expect(self.page.locator("#net")).to_have_text("$2,400")
        expect(self.page.locator("#cash")).to_have_text("$950")
        before=self.page.evaluate("() => JSON.stringify(localStorage)")
        self.page.locator("#saving").select_option("250")
        self.page.locator("#retire").select_option("60")
        self.page.locator("#debt").select_option("150")
        expect(self.page.locator("#cash")).to_have_text("$540")
        expect(self.page.locator("#reserve")).to_have_text("$350")
        expect(self.page.locator("#balance")).to_have_text("$250")
        self.page.locator("#reveal").click()
        expect(self.page.locator("#event-title")).to_contain_text("$320")
        expect(self.page.locator("#cash")).to_have_text("$220")
        self.page.locator("#response").select_option("reserve")
        expect(self.page.locator("#cash")).to_have_text("$540")
        expect(self.page.locator("#reserve")).to_have_text("$30")
        self.page.locator("#finish").click()
        expect(self.page.locator("#outcome")).to_contain_text("without new debt")
        self.page.locator("#retry").click()
        self.page.locator("#reveal").click()
        self.page.locator("#response").select_option("credit")
        expect(self.page.locator("#balance")).to_have_text("$570")
        expect(self.page.locator("#reserve")).to_have_text("$350")
        self.page.locator("#finish").click()
        expect(self.page.locator("#outcome")).to_contain_text("new debt")
        self.assertEqual(before,self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.page.locator("#restart").click()
        expect(self.page.locator("#cash")).to_have_text("$950")
        self.assert_no_errors()

    def test_24_academy_independence_shortfall_and_reset(self):
        self.page.goto(BASE_URL.rstrip("/") + "/academy-independence.html", wait_until="domcontentloaded")
        self.page.locator("#scenario").select_option("tight")
        self.page.locator("#housing").select_option("1500")
        self.page.locator("#transport").select_option("600")
        self.page.locator("#food").select_option("620")
        self.page.locator("#saving").select_option("250")
        expect(self.page.locator("#cash")).to_have_text("-$1,470")
        expect(self.page.locator("#reserve")).to_have_text("$100")
        self.page.locator("#reveal").click()
        self.page.locator("#response").select_option("reserve")
        expect(self.page.locator("#cash")).to_have_text("-$1,580")
        expect(self.page.locator("#reserve")).to_have_text("$0")
        self.page.locator("#finish").click()
        expect(self.page.locator("#outcome")).to_have_text("Your plan needs adjustment")
        expect(self.page.locator("#feedback")).to_contain_text("not funded")
        self.page.reload(wait_until="domcontentloaded")
        expect(self.page.locator("#net")).to_have_text("$2,400")
        expect(self.page.locator("#cash")).to_have_text("$950")
        self.assert_no_errors()



    def test_25_academy_year_carries_balances_and_interest(self):
        self.page.goto(BASE_URL.rstrip("/") + "/academy-independence.html", wait_until="domcontentloaded")
        self.page.locator("#first-year-link").click()
        expect(self.page.locator("#cash")).to_have_text("$870.00")
        expect(self.page.locator("#debt")).to_have_text("$562.00")
        expect(self.page.locator("#reserve")).to_have_text("$200.00")
        before=self.page.evaluate("() => JSON.stringify(localStorage)")
        self.page.locator("#reveal").click()
        self.page.locator("#commit").click()
        expect(self.page.locator("#month-label")).to_have_text("Month 2 of 12")
        expect(self.page.locator("#history tr")).to_have_count(1)
        self.page.locator("#reveal").click()
        expect(self.page.locator("#cash")).to_have_text("$1,120.00")
        self.page.locator("#funding").select_option("card")
        expect(self.page.locator("#cash")).to_have_text("$1,440.00")
        expect(self.page.locator("#debt")).to_have_text("$843.24")
        self.page.locator("#commit").click()
        for _ in range(10):
            self.page.locator("#reveal").click()
            expect(self.page.locator("#commit")).to_be_enabled()
            self.page.locator("#commit").click()
        expect(self.page.locator("#history tr")).to_have_count(12)
        expect(self.page.locator("#month-label")).to_have_text("12 of 12 months complete")
        expect(self.page.locator("#year-review")).to_contain_text("Total interest charged")
        self.assertEqual(before,self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.page.locator("#restart").click()
        expect(self.page.locator("#history tr")).to_have_count(0)
        expect(self.page.locator("#cash")).to_have_text("$870.00")
        self.assert_no_errors()

    def test_26_academy_year_prevents_unfunded_month(self):
        self.page.goto(BASE_URL.rstrip("/") + "/academy-first-year.html", wait_until="domcontentloaded")
        for field,value in [("food","600"),("optional","400"),("extra","1000"),("saving","400"),("retirement","250")]:
            self.page.locator("#"+field).select_option(value)
        self.page.locator("#reveal").click()
        expect(self.page.locator("#cash")).to_have_text("-$882.00")
        expect(self.page.locator("#commit")).to_be_disabled()
        self.page.locator("#funding").select_option("reserve")
        expect(self.page.locator("#cash")).to_have_text("-$782.00")
        expect(self.page.locator("#commit")).to_be_disabled()
        self.page.locator("#extra").select_option("0")
        self.page.locator("#optional").select_option("0")
        expect(self.page.locator("#commit")).to_be_enabled()
        self.page.locator("#commit").click()
        expect(self.page.locator("#history tr")).to_have_count(1)
        self.page.reload(wait_until="domcontentloaded")
        expect(self.page.locator("#month-label")).to_have_text("Month 1 of 12")
        expect(self.page.locator("#history tr")).to_have_count(0)
        self.assert_no_errors()



    def test_27_academy_applied_questions_have_distinct_prompts_and_feedback(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        quality=self.page.evaluate("""() => {
            const courses=window.MoneyRebootAcademyCurriculum||[];
            const finals=window.MoneyRebootAcademyAssessments||{};
            const units=courses.flatMap(c=>c.units);
            const questions=new Set(units.map(u=>u.question));
            const finalQuestions=Object.values(finals).flat().map(q=>q.question);
            return {
                count:units.length,
                unique:questions.size,
                valid:units.every(u=>u.question.length>20&&!u.text.includes(u.question)&&u.answers.length===3&&new Set(u.answers).size===3&&u.explain.length>10),
                distinctFinals:finalQuestions.every(q=>!questions.has(q))
            };
        }""")
        self.assertEqual(111,quality["count"])
        self.assertEqual(111,quality["unique"])
        self.assertTrue(quality["valid"])
        self.assertTrue(quality["distinctFinals"])
        base_points=self.restore_academy_prerequisites("money-math")
        self.page.locator("#course-search").fill("Money Math Workshop")
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        expect(self.page.locator("#lesson-question")).to_contain_text("balance is $72")
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+0))
        expect(self.page.locator("#lesson-feedback")).not_to_contain_text("53")
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#lesson-recap")).to_contain_text("72 − 19 = 53")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        self.assert_no_errors()



    def test_28_academy_calculated_answers_require_actual_math(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        base_points=self.restore_academy_prerequisites("job-pay")
        self.page.locator("#course-search").fill("Jobs and Paychecks")
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        expect(self.page.locator("#calculated-answer")).to_be_visible()
        expect(self.page.locator("#quiz-choices button")).to_have_count(0)
        self.page.locator("#calculated-answer").fill("not a number")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#lesson-feedback")).to_contain_text("valid numeric")
        self.page.locator("#calculated-answer").fill("233")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+0))
        expect(self.page.locator("#lesson-feedback")).not_to_contain_text("234")
        self.page.locator("#calculated-answer").fill("$234")
        self.page.locator("#calculated-answer").press("Enter")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        expect(self.page.locator("#lesson-recap")).to_contain_text("234")
        self.page.locator("#calculated-answer").fill("408.00")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+80))
        expect(self.page.locator("#quiz-choices button")).to_have_count(3)
        self.assert_no_errors()

    def test_29_academy_calculated_decimal_and_percent_answers(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        base_points=self.restore_academy_prerequisites("compound-growth")
        self.page.locator("#course-search").fill("The Power of Compounding")
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        self.page.locator("#calculated-answer").fill("220")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+0))
        self.page.locator("#calculated-answer").fill("220.50")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        self.page.locator("#return-catalog").click()
        base_points=self.restore_academy_prerequisites("risk-and-diversification")
        self.page.locator("#course-search").fill("Risk & Diversification")
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        self.page.locator("#calculated-answer").fill("15%")
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+40))
        self.assert_no_errors()



    def test_30_academy_multistep_paycheck_final(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        base_points=self.restore_academy_prerequisites("job-pay")
        self.page.locator("#course-search").fill("Jobs and Paychecks")
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        self.page.locator("#calculated-answer").fill("234")
        self.page.locator("#submit-lesson").click()
        self.page.locator("#calculated-answer").fill("408")
        self.page.locator("#submit-lesson").click()
        self.page.locator('#quiz-choices button[data-choice="2"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#final-exam")).to_contain_text("5 overtime hours")
        expect(self.page.locator("#final-exam")).to_contain_text("two paychecks")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+120))
        self.page.locator("#academy-exam-number-0").fill("760")
        self.page.locator("#academy-exam-number-1").fill("350")
        self.page.locator('input[name="academy-exam-2"][value="0"]').check()
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#exam-feedback")).to_contain_text("2 of 3 correctly")
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+120))
        self.page.locator("#academy-exam-number-0").fill("652")
        self.page.locator("#submit-exam").click()
        expect(self.page.locator("#academy-points")).to_have_text(str(base_points+140))
        expect(self.page.locator("#class-project")).to_be_visible()
        self.assert_no_errors()



    def test_31_academy_offline_progress_contract(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        result=self.page.evaluate("""async () => {
            const m=await import('./academy/progress.mjs');
            const catalog=[{id:'money',units:[{},{}]},{id:'saving',units:[{},{},{}]}];
            const a={version:1,courses:{money:{lessons:1,exam:false,project:false}}};
            const b={version:1,courses:{money:{lessons:2,exam:true,project:false},saving:{lessons:1,exam:false,project:false}}};
            const merged=m.mergeProgress(a,b,catalog);
            const rejected=[
              {version:1,courses:{money:{lessons:1,exam:true,project:false}}},
              {version:1,courses:{money:{lessons:2,exam:false,project:true}}},
              {version:1,courses:{money:{lessons:3,exam:false,project:false}}},
              {version:1,courses:{unknown:{lessons:1,exam:false,project:false}}},
              {version:1,courses:{money:{lessons:1,exam:false,project:false,name:'fictional'}}},
              {version:1,courses:{},points:9000},
              {version:2,courses:{}}
            ].every(p=>{try{m.validateProgress(p,catalog);return false;}catch{return true;}});
            return {summary:m.summarizeProgress(merged,catalog),next:m.nextStep(merged,catalog,'money'),saving:m.nextStep(merged,catalog,'saving'),rejected,stable:JSON.stringify(merged)===JSON.stringify(m.mergeProgress(merged,a,catalog))};
        }""")
        self.assertEqual({"lessons":3,"exams":1,"projects":0,"totalLessons":5,"totalCourses":2,"points":140},result["summary"])
        self.assertEqual({"kind":"project"},result["next"])
        self.assertEqual({"kind":"lesson","index":1},result["saving"])
        self.assertTrue(result["rejected"])
        self.assertTrue(result["stable"])
        self.assert_no_errors()



    def test_32_academy_session_report_tracks_and_resumes_without_storage(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        stored_before=self.page.evaluate("() => JSON.stringify(localStorage)")
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#parent-report")).to_be_visible()
        expect(self.page.locator("#report-lessons")).to_have_text("0 / 119")
        expect(self.page.locator("#report-body [role=progressbar]")).to_have_count(9)
        self.page.locator("#report-back").click()
        self.page.locator("#course-grid .course").first.get_by_role("button",name="Enter class").click()
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-lessons")).to_have_text("1 / 119")
        expect(self.page.locator("#report-body")).to_contain_text("Next: Lesson 2")
        self.page.locator("#report-body").get_by_role("button",name="Resume class").click()
        expect(self.page.locator("#lesson-question")).to_contain_text("receive $42")
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-body")).to_contain_text("Final exam ready")
        self.page.locator("#report-body").get_by_role("button",name="Take exam").click()
        for i,choice in enumerate((1,1,0)):
            self.page.locator(f'input[name="academy-exam-{i}"][value="{choice}"]').check()
        self.page.locator("#submit-exam").click()
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-exams")).to_have_text("1 / 41")
        expect(self.page.locator("#report-body")).to_contain_text("Parent-reviewed project pending")
        self.page.locator("#report-body").get_by_role("button",name="View project").click()
        self.page.locator("#confirm-project").click()
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-completed")).to_have_text("1 / 41")
        self.page.locator("#report-body").get_by_role("button",name="View certificate").click()
        expect(self.page.locator("#academy-certificate")).to_be_visible()
        self.assertEqual(stored_before,self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.page.reload(wait_until="domcontentloaded")
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-lessons")).to_have_text("0 / 119")
        self.assert_no_errors()



    def test_33_academy_guided_start_resume_and_filters(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        expect(self.page.locator("#recommended-class")).to_contain_text("Money Fundamentals")
        expect(self.page.locator("#recommended-class-action")).to_have_text("Start class")
        self.page.locator("#recommended-class-action").click()
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#recommended-class-action")).to_have_text("Resume class")
        expect(self.page.locator("#recommended-class")).to_contain_text("Next: Lesson 2")
        self.page.locator("#course-status-filter").select_option("in-progress")
        expect(self.page.locator("#course-grid .course")).to_have_count(1)
        self.page.locator("#course-status-filter").select_option("completed")
        expect(self.page.locator("#course-grid")).to_contain_text("No matching courses")
        self.page.locator("#clear-course-filters").click()
        expect(self.page.locator("#course-grid .course")).to_have_count(41)
        self.page.locator("#recommended-class-action").click()
        expect(self.page.locator("#lesson-question")).to_contain_text("receive $42")
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#recommended-class-action")).to_have_text("Take final exam")
        self.page.locator("#catalog-learning-report").click()
        expect(self.page.locator("#parent-report")).to_be_visible()
        expect(self.page.locator("#report-lessons")).to_have_text("2 / 119")
        self.page.locator("#report-back").click()
        self.page.locator("#recommended-class-action").click()
        for i,choice in enumerate((1,1,0)):
            self.page.locator(f'input[name="academy-exam-{i}"][value="{choice}"]').check()
        self.page.locator("#submit-exam").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#recommended-class-action")).to_have_text("Finish project")
        self.page.locator("#recommended-class-action").click()
        self.page.locator("#confirm-project").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#recommended-class")).to_contain_text("Suggested next course")
        expect(self.page.locator("#recommended-class")).not_to_contain_text("Money Fundamentals")
        self.page.locator("#course-status-filter").select_option("completed")
        expect(self.page.locator("#course-grid .course")).to_have_count(1)
        self.assert_no_errors()



    def test_34_academy_private_backup_restore_is_explicit_and_validated(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        stored_before=self.page.evaluate("() => JSON.stringify(localStorage)")
        self.page.locator("#recommended-class-action").click()
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-lessons")).to_have_text("1 / 119")
        with self.page.expect_download() as info:
            self.page.locator("#download-progress").click()
        download=info.value
        self.assertEqual("money-reboot-academy-progress.json",download.suggested_filename)
        with open(download.path(),"rb") as handle:
            backup=handle.read()
        import json
        self.assertEqual({"version":1,"courses":{"money":{"lessons":1,"exam":False,"project":False}}},json.loads(backup))
        self.page.reload(wait_until="domcontentloaded")
        self.page.locator("#open-parent-report").click()
        expect(self.page.locator("#report-lessons")).to_have_text("0 / 119")
        self.page.locator("#restore-progress-file").set_input_files({"name":"bad.json","mimeType":"application/json","buffer":b'{"version":1,"courses":{"money":{"lessons":1,"exam":true,"project":false}}}'})
        expect(self.page.locator("#backup-status")).to_contain_text("not a valid")
        expect(self.page.locator("#confirm-progress-restore")).to_be_disabled()
        self.page.locator("#restore-progress-file").set_input_files({"name":"progress.json","mimeType":"application/json","buffer":backup})
        expect(self.page.locator("#backup-status")).to_contain_text("File ready: 1 lessons")
        expect(self.page.locator("#report-lessons")).to_have_text("0 / 119")
        self.page.locator("#confirm-progress-restore").click()
        expect(self.page.locator("#report-lessons")).to_have_text("1 / 119")
        self.page.locator("#report-body").get_by_role("button",name="Resume class").click()
        expect(self.page.locator("#lesson-question")).to_contain_text("receive $42")
        self.assertEqual(stored_before,self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.assert_no_errors()



    def test_35_academy_learner_slots_isolate_progress(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        stored_before=self.page.evaluate("() => JSON.stringify(localStorage)")
        self.page.locator("#recommended-class-action").click()
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        expect(self.page.locator("#academy-points")).to_have_text("40")
        self.page.locator("#add-learner").click()
        expect(self.page.locator("#learner-select")).to_have_value("2")
        expect(self.page.locator("#academy-points")).to_have_text("0")
        self.page.locator("#catalog-learning-report").click()
        expect(self.page.locator("#parent-report-title")).to_contain_text("Learner 2")
        expect(self.page.locator("#report-lessons")).to_have_text("0 / 119")
        self.page.locator("#learner-select").select_option("1")
        expect(self.page.locator("#academy-points")).to_have_text("40")
        expect(self.page.locator("#recommended-class-action")).to_have_text("Resume class")
        self.page.locator("#learner-select").select_option("2")
        self.page.locator("#remove-learner").click()
        expect(self.page.locator("#remove-learner")).to_have_text("Confirm remove learner")
        self.page.locator("#cancel-remove-learner").click()
        expect(self.page.locator("#learner-select option")).to_have_count(2)
        self.page.locator("#remove-learner").click()
        self.page.locator("#remove-learner").click()
        expect(self.page.locator("#learner-select option")).to_have_count(1)
        expect(self.page.locator("#academy-points")).to_have_text("40")
        for i in range(5):
            self.page.locator("#add-learner").click()
        expect(self.page.locator("#learner-select option")).to_have_count(6)
        expect(self.page.locator("#add-learner")).to_be_disabled()
        self.assertEqual(stored_before,self.page.evaluate("() => JSON.stringify(localStorage)"))
        self.page.reload(wait_until="domcontentloaded")
        expect(self.page.locator("#learner-select option")).to_have_count(1)
        expect(self.page.locator("#academy-points")).to_have_text("0")
        self.assert_no_errors()



    def test_36_academy_courses_unlock_strictly_in_order(self):
        self.page.goto(BASE_URL.rstrip("/") + "/family-learning.html", wait_until="domcontentloaded")
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(1)
        expect(self.page.locator("#course-grid .course button:disabled")).to_have_count(40)
        self.page.locator("#course-search").fill("Jobs and Paychecks")
        expect(self.page.locator("#course-grid .course button")).to_be_disabled()
        self.page.locator("#course-search").fill("")
        self.page.locator("#recommended-class-action").click()
        self.page.locator('#quiz-choices button[data-choice="0"]').click()
        self.page.locator("#submit-lesson").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(1)
        self.page.locator("#recommended-class-action").click()
        self.page.locator('#quiz-choices button[data-choice="1"]').click()
        self.page.locator("#submit-lesson").click()
        for i,choice in enumerate((1,1,0)):
            self.page.locator(f'input[name="academy-exam-{i}"][value="{choice}"]').check()
        self.page.locator("#submit-exam").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(1)
        self.page.locator("#recommended-class-action").click()
        self.page.locator("#confirm-project").click()
        self.page.locator("#return-catalog").click()
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(2)
        expect(self.page.locator("#course-grid .course").nth(1).get_by_role("button")).to_have_text("Enter class")
        self.page.locator("#open-parent-report").click()
        self.page.locator("#restore-progress-file").set_input_files({"name":"skipped.json","mimeType":"application/json","buffer":b'{"version":1,"courses":{"banking":{"lessons":2,"exam":true,"project":true}}}'})
        expect(self.page.locator("#backup-status")).to_contain_text("not a valid")
        expect(self.page.locator("#confirm-progress-restore")).to_be_disabled()
        expect(self.page.locator("#report-completed")).to_have_text("1 / 41")
        self.page.locator("#add-learner").click()
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(1)
        self.page.locator("#learner-select").select_option("1")
        expect(self.page.locator("#course-grid .course button:enabled")).to_have_count(2)
        self.assert_no_errors()



    def test_37_renewal_panel_mocked_provider_and_mobile_layout(self):
        # Isolated frontend integration, no Supabase sessions or Stripe requests.
        # Inject only a fictional server capability and mock responses into the
        # exact production component; never enable the real application gate.
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.evaluate("""async () => {
            const {mountRenewalPanel}=await import('/billing/subscription_renewal_ui.mjs');
            const fixture=document.createElement('div');
            fixture.id='renewal-browser-fixture';
            fixture.style.cssText='position:fixed;z-index:99999;inset:0;padding:12px;overflow:auto;background:#111;';
            fixture.className='mr-billing-test-panel';
            document.body.append(fixture);
            const now=Math.floor(Date.now()/1000), effectiveAt=now+86400;
            const identity={owner:'fictional-owner',token:'fictional-token'};
            const capability={environment:'test',renewalReady:true,renewalState:'available',billingState:'active',membership:'plus',familyMembership:true,renewalBaseMonthlyCents:1199,closurePending:false,cancellationScheduled:false,expiresAt:new Date(effectiveAt*1000).toISOString()};
            const quote={quoteId:'1ab2cd34-1234-4567-89ab-abcdef123456',currentPlan:'plus',currentFamily:true,targetPlan:'basic',targetFamily:true,effectiveAt,expiresAt:now+120,subtotalCents:998,taxCents:0,totalCents:998,immediateChargeCents:0,taxStatus:'sandbox_tax_not_collecting',accessAfterPaidRenewal:true};
            let calls=0;
            const controller=mountRenewalPanel({parent:fixture,getIdentity:async()=>identity,stillOwner:async()=>true,fetchImpl:async(_url,options)=>{
                const request=JSON.parse(options.body);calls++;
                if(request.action==='quote')return new Response(JSON.stringify({quote}),{status:200});
                if(request.action==='confirm'&&request.consent.accepted===true&&request.consent.totalCents===998)return new Response(JSON.stringify({status:'scheduled',targetPlan:'basic',targetFamily:true,effectiveAt,immediateChargeCents:0,accessAfterPaidRenewal:true}),{status:200});
                throw Error('Unexpected fixture action');
            }});
            fixture.controller=controller;
            fixture.calls=()=>calls;
            controller.configure(capability,identity);
        }""")
        panel=self.page.locator("#renewal-browser-fixture .mr-renewal-panel")
        expect(panel).to_be_visible()
        expect(panel.get_by_role("button", name="Review renewal price")).to_be_disabled()
        panel.get_by_label("Next renewal plan").select_option("basic")
        panel.get_by_role("button", name="Review renewal price").click()
        expect(panel.locator(".mr-renewal-summary")).to_be_visible()
        expect(panel.locator(".mr-renewal-summary")).to_contain_text("$9.98")
        expect(panel.locator(".mr-renewal-summary")).to_contain_text("$0.00")
        expect(panel.get_by_role("button", name="Schedule change")).to_be_disabled()
        self.assertTrue(panel.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"))
        panel.get_by_label("I confirm this plan and amount for the next paid renewal.").check()
        panel.get_by_role("button", name="Schedule change").click()
        expect(panel.get_by_role("status")).to_contain_text("Scheduled: Basic + Family Pack")
        self.assertEqual(2, self.page.locator("#renewal-browser-fixture").evaluate("(e)=>e.calls()"))
        self.page.locator("#renewal-browser-fixture").evaluate("(e)=>{e.controller.invalidate();}")
        expect(panel).to_be_hidden()
        self.assert_no_errors()

    def test_39_checkout_recovery_mocked_browser(self):
        # Exact published UI on an isolated fictional page, without an actual
        # Auth user, Stripe session, payment, or external API request.
        self.page.set_viewport_size({"width": 390, "height": 844})
        html = """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="/billing/stripe_beta_ui.css">
        <main><section id="pro-command-center"><div class="mr-plus-price"><p class="mr-plus-not-available">Unavailable</p></div></section></main>
        <script>
        const user={id:"fictional-owner",email_confirmed_at:"2026-12-16T12:00:00Z",is_anonymous:false};
        const session={access_token:"fictional-token",user};
        window.moneyRebootAuthClient={auth:{getSession:async()=>({data:{session}}),getUser:async()=>({data:{user}})}};
        const expiry=Math.floor(Date.now()/1000)+1800;
        window.qaCalls=[];
        window.qaState="checkout_open";
        window.fetch=async (_url,opts)=>{
          const request=JSON.parse(opts.body);window.qaCalls.push(request.action);
          const base={environment:"test",checkoutReady:true,pricingVersion:"launch_2026_12",monthlyCents:{basic:699,plus:1199},closurePending:false,canStartCheckout:false,canOpenPortal:false};
          if(request.action==="status")return new Response(JSON.stringify({...base,billingState:window.qaState,canResumeCheckout:window.qaState==="checkout_open",
            pendingCheckout:window.qaState==="checkout_open"?{plan:"basic",familyPack:true,monthlyCents:998,expiresAt:expiry}:null}));
          if(request.action==="resume"&&request.plan==="basic"&&request.familyPack===true&&request.expectedCents===998&&request.expiresAt===expiry)
            return new Response(JSON.stringify({environment:"test",url:"https://checkout.stripe.com/c/pay/cs_test_mock"}));
          throw Error("Unexpected fixture action");
        };
        </script><script type="module" src="/billing/stripe_beta_ui.js"></script>"""
        self.context.route("**/qa-billing-recovery-fixture", lambda route: route.fulfill(status=200, content_type="text/html", body=html))
        self.context.route("https://checkout.stripe.com/c/pay/cs_test_mock", lambda route: route.fulfill(status=200, content_type="text/plain", body="Fictional hosted checkout only"))
        self.page.goto(BASE_URL + "/qa-billing-recovery-fixture", wait_until="load")
        panel=self.page.locator("#mr-billing-test-panel")
        resume=panel.get_by_role("button",name="Resume test checkout: Basic + Family Pack — $9.98/mo")
        expect(resume).to_be_visible()
        expect(panel.get_by_role("button",name="Test Basic — $6.99/mo")).to_be_hidden()
        expect(panel.get_by_role("button",name="Test Plus — $11.99/mo")).to_be_hidden()
        self.assertTrue(panel.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1"))
        initial=self.page.evaluate("window.qaCalls.length")
        self.page.evaluate('window.qaState="sync_pending"')
        panel.get_by_role("button",name="Refresh billing status").click()
        expect(panel.get_by_role("status").first).to_contain_text("Do not start another subscription")
        expect(resume).to_be_hidden()
        self.page.evaluate('window.qaState="checkout_open"')
        panel.get_by_role("button",name="Refresh billing status").click()
        expect(resume).to_be_visible()
        self.assertEqual(["status"]*(initial+2), self.page.evaluate("window.qaCalls"))
        resume.click()
        expect(self.page.locator("body")).to_have_text("Fictional hosted checkout only")
        self.assert_no_errors()


    def test_40_stable_manual_transaction_identity_and_editor(self):
        # Local fictional-only contract: actual browser crypto, public module,
        # backup validator and transaction editor. No network account writes.
        result=self.page.evaluate("""async () => {
          const {prepareManualTransactionIds,needsManualTransactionIds}=await import('/cloud/supabase_document_store.mjs?v=20261217-manual-ids1');
          const original=window.moneyRebootApp.snapshot();
          const date=document.querySelector("#month").value+"-13";
          const legacy=window.moneyRebootValidateBackup({...original,tx:[{name:"Identity QA groceries",amount:12.34,date,type:"Expense",category:"Food"},
            {name:"Identity QA groceries",amount:12.34,date,type:"Expense",category:"Food"}]});
          const before=JSON.stringify(legacy);
          const next=prepareManualTransactionIds(legacy).document;
          const clean=window.moneyRebootValidateBackup(next);
          let duplicateRejected=false;
          try{window.moneyRebootValidateBackup({...next,tx:[next.tx[0],next.tx[0]]});}catch{duplicateRejected=true;}
          window.moneyRebootApp.replaceDocument(clean);
          return {legacyUnchanged:before===JSON.stringify(legacy),needsUpgrade:needsManualTransactionIds(legacy),
            ids:clean.tx.map(t=>t.manualId),duplicateRejected};
        }""")
        self.assertTrue(result["legacyUnchanged"] and result["needsUpgrade"] and result["duplicateRejected"])
        self.assertNotEqual(result["ids"][0],result["ids"][1])
        self.assertRegex(result["ids"][0],r"^[0-9a-f-]{36}$")
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        self.page.get_by_role("button",name="Edit Identity QA groceries").first.click()
        self.page.locator("#mr-edit-amount").fill("13.45")
        self.page.get_by_role("button",name="Save changes",exact=True).click()
        current=self.page.evaluate("window.moneyRebootApp.snapshot().tx")
        self.assertEqual(result["ids"],[r["manualId"] for r in current])
        self.assertAlmostEqual(current[0]["amount"],13.45)
        self.assertAlmostEqual(current[1]["amount"],12.34)
        self.assert_no_errors()


    def test_41_transaction_edit_survives_reorder_and_rejects_stale_data(self):
        self.page.evaluate("""() => {
          const doc = window.moneyRebootApp.snapshot();
          const date = document.querySelector('#month').value + '-13';
          doc.tx = ['Lunch', 'Dinner'].map(name => ({
            date, name, type: 'Expense', category: 'Food', amount: 10
          }));
          window.moneyRebootApp.replaceDocument(doc);
        }""")
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        edit = self.page.get_by_role("button", name="Edit Dinner", exact=True)
        save = self.page.get_by_role("button", name="Save changes", exact=True)
        amount = self.page.locator("#mr-edit-amount")
        edit.click()
        amount.fill("22.50")
        self.page.evaluate("() => { data.tx.reverse(); window.moneyRebootApp.renderCurrent() }")
        save.click()
        rows = self.page.evaluate("window.moneyRebootApp.snapshot().tx")
        self.assertEqual([(r["name"], r["amount"]) for r in rows], [("Dinner", 22.5), ("Lunch", 10)])

        edit.click()
        amount.fill("30")
        self.page.evaluate("""() => {
          const doc = window.moneyRebootApp.snapshot();
          doc.tx[0].amount = 40;
          window.moneyRebootApp.replaceDocument(doc);
        }""")
        save.click()
        expect(self.page.locator("#mr-toast")).to_contain_text("Edit canceled")
        self.assertEqual(self.page.evaluate("window.moneyRebootApp.snapshot().tx[0].amount"), 40)

        edit.click()
        self.page.locator("#mr-edit-name").fill("   ")
        save.click()
        expect(self.page.locator("#mr-editor")).to_be_visible()
        self.page.locator("#mr-cancel-edit").click()
        self.assertEqual(self.page.evaluate("window.moneyRebootApp.snapshot().tx[0].name"), "Dinner")
        self.assert_no_errors()


    def test_42_undo_edit_across_months_and_guard_newer_changes(self):
        original = self.page.evaluate("""() => {
          const doc = window.moneyRebootApp.snapshot();
          const date = document.querySelector('#month').value + '-13';
          doc.tx = [1, 2].map(n => ({
            date, name: 'Lunch', type: 'Expense', category: 'Food', amount: 10,
            manualId: '00000000-0000-4000-8000-00000000000' + n
          }));
          window.moneyRebootApp.replaceDocument(doc);
          return doc.tx;
        }""")
        self.open_group("tracking")
        self.page.locator('#nav button[onclick*="transactions"]').click()
        edit = self.page.get_by_role("button", name="Edit Lunch", exact=True).last
        save = self.page.get_by_role("button", name="Save changes", exact=True)
        undo = self.page.locator("#mr-toast button")
        month = self.page.locator("#month")
        start = month.input_value()
        target = "2031-03" if start != "2031-03" else "2031-04"
        edit.click()
        self.page.locator("#mr-edit-date").fill(target + "-05")
        self.page.locator("#mr-edit-name").fill("Refund")
        self.page.locator("#mr-edit-type").select_option("Income")
        self.page.locator("#mr-edit-category").select_option("Other")
        self.page.locator("#mr-edit-amount").fill("27.99")
        save.click()
        expect(month).to_have_value(target)
        self.page.evaluate("() => { data.tx.reverse(); window.moneyRebootApp.renderCurrent() }")
        undo.click()
        expect(month).to_have_value(start)
        self.assertEqual(self.page.evaluate("window.moneyRebootApp.snapshot().tx"), original[::-1])
        self.assertEqual(self.page.evaluate("JSON.parse(localStorage.getItem('moneyreset-v1')).tx"), original[::-1])

        edit.click()
        self.page.locator("#mr-edit-amount").fill("20")
        save.click()
        self.page.evaluate("() => { data.tx[1].amount = 30 }")
        undo.click()
        expect(self.page.locator("#mr-toast")).to_contain_text("Cannot undo")
        self.assertEqual(self.page.evaluate("window.moneyRebootApp.snapshot().tx[1].amount"), 30)

        self.page.evaluate("() => window.remove('tx', 0)")
        self.page.evaluate("() => window.moneyRebootApp.replaceDocument(window.moneyRebootApp.snapshot())")
        undo.click()
        expect(self.page.locator("#mr-toast")).to_contain_text("plan has changed")
        self.assertEqual(self.page.evaluate("window.moneyRebootApp.snapshot().tx.length"), 1)
        self.assert_no_errors()


    def test_43_mobile_transaction_cloud_save_and_reload(self):
        self.context.close()
        self.context = self.browser.new_context(
            viewport={"width": 360, "height": 740}, is_mobile=True, has_touch=True)
        self.page = self.context.new_page()
        page = self.page
        page.set_default_timeout(6000)
        page.on("pageerror", lambda error: self.javascript_errors.append(str(error)))
        page.goto(BASE_URL)
        page.wait_for_function("!!window.moneyRebootCloud")
        # Mock only the client boundary. Use the release editor, workspace and store.
        page.evaluate("""() => {
          const user = {id:'fixture-owner'};
          const date = document.querySelector('#month').value + '-09';
          const tx = [{name:'Mobile QA', amount:12, date, type:'Expense', category:'Food'}];
          window.fixtureRow = {user_id:user.id, created_at:'2026-12-01T00:00:00Z',
            revision:1, payload:window.moneyRebootValidateBackup({...window.moneyRebootApp.snapshot(), tx})};
          window.moneyRebootAuthClient = {
            auth:{getSession:async()=>({data:{session:{user,access_token:'fixture'}}}),
                  getUser:async()=>({data:{user}})},
            from:()=>({
              select(){return this}, setHeader(){return this},
              eq(key,value){if(fixtureRow[key]!==value) throw Error(key); return this},
              update({payload}){this.payload=payload;return this},
              async maybeSingle(){
                if(this.payload){fixtureRow.payload=this.payload;fixtureRow.revision++}
                return {data:structuredClone(fixtureRow)};
              }
            })
          };
          window.dispatchEvent(new CustomEvent('moneyreboot:auth',{detail:{userId:user.id}}));
        }""")
        page.wait_for_function("window.moneyRebootCloud.isActive()")
        local = page.evaluate("localStorage.getItem('moneyreset-v1')")
        page.locator("#mr-mobile-nav-toggle").tap()
        self.open_group("tracking")
        page.locator('#nav button[onclick*="transactions"]').tap()
        edit = page.get_by_role("button", name="Edit Mobile QA", exact=True)
        edit.tap()
        self.assertTrue(page.locator("#mr-editor").evaluate(
            "el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth"))
        page.locator("#mr-edit-amount").fill("18.25")
        page.get_by_role("button", name="Save changes", exact=True).tap()
        page.locator("#mr-toast button").tap()
        self.assertEqual(page.evaluate("window.moneyRebootApp.snapshot().tx[0].amount"), 12)
        edit.tap()
        page.locator("#mr-edit-amount").fill("21.99")
        page.get_by_role("button", name="Save changes", exact=True).tap()
        self.assertEqual(page.evaluate("fixtureRow.revision"), 1)
        page.locator("#mr-cloud-manage").tap()
        page.locator("#mr-cloud-save").tap()
        page.wait_for_function("fixtureRow.revision === 2")
        saved = page.evaluate("fixtureRow.payload.tx[0]")
        self.assertEqual(saved["amount"], 21.99)
        self.assertIn("manualId", saved)
        page.evaluate("() => { data.tx[0].amount = 0 }")
        page.locator("#mr-cloud-reload").tap()
        page.wait_for_function("window.moneyRebootApp.snapshot().tx[0].amount === 21.99")
        self.assertEqual(page.evaluate("window.moneyRebootApp.snapshot().tx[0]"), saved)
        self.assertEqual(page.evaluate("localStorage.getItem('moneyreset-v1')"), local)
        self.assert_no_errors()


if __name__ == "__main__":
    unittest.main(verbosity=2)
