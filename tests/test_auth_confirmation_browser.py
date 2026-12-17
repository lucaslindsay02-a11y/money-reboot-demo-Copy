"""Isolated browser verification: no SMTP, authentic tokens, or external HTTP."""
from pathlib import Path
from urllib.parse import quote, urlencode
import os
import unittest

from playwright.sync_api import sync_playwright, expect

APP = "https://money-reboot-demo.onrender.com"
AUTH = "https://abgkkvkcslezrmbqxbht.supabase.co"
FILES = Path(__file__).resolve().parents[1]
PAGE = APP + "/auth-confirm.html"
TOKEN = "x" * 56


class ConfirmationBrowserTest(unittest.TestCase):
    def setUp(self):
        self.runtime = sync_playwright().start()
        self.addCleanup(self.runtime.stop)
        launch = {"headless": True, "args": ["--no-sandbox"]}
        if os.environ.get("CHROMIUM_PATH"):
            launch["executable_path"] = os.environ["CHROMIUM_PATH"]
        self.browser = self.runtime.chromium.launch(**launch)
        self.addCleanup(self.browser.close)
        self.context = self.browser.new_context(viewport={"width": 390, "height": 844})
        self.addCleanup(self.context.close)
        self.requests = []
        self.errors = []
        self.page = self.context.new_page()
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))

        def route(request_route):
            url = request_route.request.url
            self.requests.append(url)
            for path, mime in [
                ("auth-confirm.html", "text/html"),
                ("auth-confirm.css", "text/css"),
                ("auth-confirm.mjs", "text/javascript"),
            ]:
                if url == APP + "/" + path:
                    return request_route.fulfill(status=200, content_type=mime, body=(FILES / path).read_text())
            if url.startswith(AUTH + "/auth/v1/verify?"):
                return request_route.fulfill(status=200, content_type="text/plain", body="Synthetic verification only")
            return request_route.abort()

        self.context.route("**/*", route)

    def test_first_party_confirmation_requires_click(self):
        for kind, title, button in [
            ("email", "Confirm your email", "Confirm email"),
            ("recovery", "Reset your password", "Continue to password reset"),
        ]:
            with self.subTest(kind=kind):
                self.requests.clear()
                href = AUTH + "/auth/v1/verify?" + urlencode({"token":TOKEN,"type":kind,"redirect_to":APP + "/"})
                self.page.goto(PAGE+"#confirmation_url="+quote(href, safe=""))
                expect(self.page.get_by_role("heading", name=title)).to_be_visible()
                if kind == "recovery":
                    expect(self.page.locator("#action-continue")).to_be_disabled()
                    self.page.fill("#reset-word", "reset")
                expect(self.page.get_by_role("button", name=button)).to_be_enabled()
                self.assertEqual(self.page.url, PAGE)
                self.assertFalse(any(AUTH in url or TOKEN in url for url in self.requests))
                self.assertNotIn(TOKEN, self.page.content())
                self.assertEqual(self.page.evaluate("localStorage.length + sessionStorage.length"),0)
                self.page.get_by_role("button", name=button).focus()
                self.page.keyboard.press("Enter")
                self.page.wait_for_url(href)
                self.assertEqual([u for u in self.requests if u.startswith(AUTH)],[href])
                self.assertEqual(self.errors, [])

    def test_new_email_in_same_tab_uses_new_link(self):
        self.page.goto(PAGE)
        expect(self.page.get_by_role("heading", name="This link is unavailable")).to_be_visible()
        href = AUTH + "/auth/v1/verify?" + urlencode({"token":TOKEN,"type":"recovery","redirect_to":APP + "/"})
        self.page.goto(PAGE+"#confirmation_url="+quote(href, safe=""))
        expect(self.page.get_by_role("heading", name="Reset your password")).to_be_visible()
        self.assertEqual(self.page.url, PAGE)
        self.assertFalse(any(AUTH in url or TOKEN in url for url in self.requests))
        self.page.fill("#reset-word", "RESET")
        self.page.keyboard.press("Enter")
        self.page.wait_for_url(href)
        self.assertEqual([u for u in self.requests if u.startswith(AUTH)],[href])

    def test_unsafe_link_stays_local(self):
        self.page.goto(PAGE+"#confirmation_url="+quote("https://evil.example/verify",safe=""))
        expect(self.page.get_by_role("heading", name="This link is unavailable")).to_be_visible()
        expect(self.page.locator("#action-continue")).to_be_hidden()
        self.assertEqual(self.page.url, PAGE)
        self.assertTrue(all(u.startswith(APP) for u in self.requests))
        self.assertEqual(self.errors, [])

    def test_reset_preview_does_not_redeem_hash(self):
        token = "a" * 56
        self.page.goto(PAGE + "#recovery=" + token)
        button = self.page.get_by_role("button", name="Continue to password reset")
        expect(button).to_be_disabled()
        button.evaluate("element => element.click()")
        self.page.fill("#reset-word", "wrong")
        expect(button).to_be_disabled()
        self.page.fill("#reset-word", "Reset")
        expect(button).to_be_enabled()
        self.assertEqual(self.page.url, PAGE)
        self.assertFalse(any(AUTH in u or token in u for u in self.requests))
        self.assertNotIn(token, self.page.content())
        button.click()
        href = AUTH + "/auth/v1/verify?" + urlencode({"token":token,"type":"recovery","redirect_to":APP + "/"})
        self.page.wait_for_url(href)
        self.assertEqual([u for u in self.requests if u.startswith(AUTH)], [href])
