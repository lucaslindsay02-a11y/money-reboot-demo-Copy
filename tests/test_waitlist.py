"""Local browser coverage. No messages leave this fixture."""
import os
import unittest
from playwright.sync_api import sync_playwright, expect


class Waitlist(unittest.TestCase):
    def test_signup_links(self):
        base = os.environ.get("MONEY_REBOOT_BASE_URL", "http://127.0.0.1:8974")
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page()
            calls = []
            # The only expected request is the public yes/no availability check.
            # Intercept every function, including unexpected signups, before it leaves the browser.
            offer = "https://abgkkvkcslezrmbqxbht.supabase.co/functions/v1/money-reboot-live-billing/offer"
            def capture(route):
                r = route.request
                private = {"authorization", "apikey", "referer", "cookie"} & r.all_headers().keys()
                calls.append((r.method, r.url, r.post_data, private))
                route.fulfill(json={"foundingAvailable": True}, headers={"Access-Control-Allow-Origin": "*"})
            page.route("**/functions/v1/**", capture)
            for query,expected in [
                ("",""), ("?utm_source=Facebook&fbclid=private","?utm_source=facebook"),
                ("?utm_source=instagram&utm_campaign=private#activate=bogus","?utm_source=instagram"),
                ("?utm_source=unknown&email=private","?utm_source=other")
            ]:
                page.goto(base+"/waitlist.html"+query,wait_until="commit")
                expect(page).to_have_url(base+"/trial.html"+expected)
                expect(page.locator("#request")).to_be_visible()
                expect(page.locator("#offer")).to_be_visible()
                expect(page.locator("#email")).to_be_empty()
                expect(page.locator("#age")).not_to_be_checked()
            for name in ("index","welcome","payday-checklist"):
                page.goto(base+"/"+name+".html")
                expect(page.locator('a[href^="waitlist.html"]')).to_have_count(0)
                page.locator('a[href="trial.html"]').first.click()
                expect(page.locator("#request")).to_be_visible()
                expect(page.locator("#offer")).to_be_visible()
            self.assertEqual(calls, [("GET", offer, None, set())] * 7)
            browser.close()

    def test_opt_in(self):
        base = os.environ.get("MONEY_REBOOT_BASE_URL", "http://127.0.0.1:8974")
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width in (320, 390, 1366):
                with self.subTest(width=width):
                    page = browser.new_page(viewport={"width": width, "height": 820})
                    page.set_default_timeout(4000)
                    calls = []
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    ready = False

                    def intercept(route):
                        status = "ready" if ready else "paused"
                        if route.request.method == "POST":
                            data = route.request.post_data_json
                            calls.append(data)
                            status = {"join":"requested","confirm":"confirmed","remove":"removed"}[data["action"]]
                        route.fulfill(json={"status":status}, headers={"Access-Control-Allow-Origin":"*"})

                    page.route("**/functions/v1/money-reboot-waitlist", intercept)
                    page.goto(base+"/preview-privacy.html#waitlist")
                    page.click('a[href="waitlist.html?manage=1"]')
                    expect(page.locator("#intro")).to_contain_text("paused")
                    page.goto(base+"/waitlist.html?manage=1&utm_source=instagram")
                    expect(page.locator("#intro")).to_contain_text("paused")
                    expect(page.locator("form")).to_be_hidden()
                    expect(page.locator("aside a")).to_be_visible()
                    self.assertEqual(page.url,base+"/waitlist.html?manage=1&utm_source=instagram")
                    ready = True
                    page.reload()
                    page.fill("#email","tester@example.org")
                    page.click("form button")
                    self.assertFalse(calls)
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(len(calls),1)
                    self.assertEqual(calls[0]["source"],"instagram")
                    self.assertTrue(calls[0]["consent"])
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?manage=1&utm_source=instagram")
                    page.click("#again")
                    self.assertEqual(page.url,base+"/waitlist.html?manage=1&utm_source=instagram")
                    page.fill("#email","tester@example.org")
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(calls[-1]["source"],"instagram")
                    for op,expected in (("confirm","You’re on the list."),("remove","You’re off the list.")):
                        page.goto(base+"/waitlist.html#"+op+"=dummy")
                        expect(page.locator("#act")).to_be_visible()
                        self.assertEqual(page.url,base+"/waitlist.html")
                        self.assertNotEqual(calls[-1]["action"],op)
                        page.click("#act")
                        expect(page.locator("h1")).to_have_text(expected)
                        self.assertEqual(calls[-1],{"action":op,"token":"dummy"})
                    page.goto(base+"/waitlist.html?manage=1&utm_source=facebook")
                    page.fill("#email","tester@example.org")
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(calls[-1]["source"],"facebook")
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?manage=1&utm_source=facebook")
                    page.goto(base+"/waitlist.html?manage=1&utm_source=untrusted&utm_campaign=private")
                    page.fill("#email","tester@example.org")
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(calls[-1]["source"],"other")
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?manage=1&utm_source=other")
                    self.assertEqual(errors,[])
                    self.assertTrue(page.evaluate("document.documentElement.scrollWidth<=innerWidth"))
                    page.close()
            browser.close()
