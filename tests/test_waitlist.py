"""Local browser coverage. No messages leave this fixture."""
import os
import unittest
from playwright.sync_api import sync_playwright, expect


class Waitlist(unittest.TestCase):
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
                    page.goto(base+"/welcome.html?utm_source=instagram&utm_campaign=private")
                    page.click("[data-waitlist]")
                    expect(page.locator("#intro")).to_contain_text("paused")
                    expect(page.locator("form")).to_be_hidden()
                    expect(page.locator("aside a")).to_be_visible()
                    self.assertEqual(page.url,base+"/waitlist.html?utm_source=instagram")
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
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?utm_source=instagram")
                    page.click("#again")
                    self.assertEqual(page.url,base+"/waitlist.html?utm_source=instagram")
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
                    page.goto(base+"/payday-checklist.html?utm_source=facebook")
                    page.click("[data-waitlist]")
                    page.fill("#email","tester@example.org")
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(calls[-1]["source"],"facebook")
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?utm_source=facebook")
                    page.goto(base+"/waitlist.html?utm_source=untrusted&utm_campaign=private")
                    page.fill("#email","tester@example.org")
                    page.check("#consent")
                    page.click("form button")
                    expect(page.locator("h1")).to_have_text("Check your inbox.")
                    self.assertEqual(calls[-1]["source"],"other")
                    expect(page.locator("#again")).to_have_attribute("href","waitlist.html?utm_source=other")
                    self.assertEqual(errors,[])
                    self.assertTrue(page.evaluate("document.documentElement.scrollWidth<=innerWidth"))
                    page.close()
            browser.close()
