"""Run against the exact deployable site. Never submit real data or credentials."""
import os
import unittest
from playwright.sync_api import sync_playwright,expect

BASE=os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8974").rstrip("/")

class PublicTour(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runtime=sync_playwright().start()
        cls.browser=cls.runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.runtime.stop()

    def setUp(self):
        self.p=self.browser.new_page()
        self.p.set_default_timeout(6500)
        self.errors=[]
        self.p.on("pageerror",lambda e:self.errors.append(str(e)))

    def tearDown(self):
        self.p.close()
        self.assertEqual(self.errors,[])

    def test_tour(self):
        p=self.p
        p.goto(BASE+"/")
        p.evaluate("localStorage.setItem('moneyreset-v1','private-marker')")
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":820})
            p.goto(BASE+"/?utm_source=instagram")
            expect(p.locator("header [data-waitlist]")).to_have_attribute("href","waitlist.html?utm_source=instagram")
            expect(p.locator("#screens a")).to_have_count(9)
            for i in range(9):
                p.locator("#screens a").nth(i).click()
                expect(p.locator("#count")).to_have_text(f"{i+1} of 9")
                self.assertEqual(p.locator('form,input,select,textarea,[contenteditable],button,[download]').count(),0)
                self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
                self.assertFalse(p.evaluate("Boolean(window.moneyRebootApp||window.save||window.moneyRebootAuthClient)"))
                self.assertNotIn("private-marker",p.locator("body").inner_text())
            p.click("#next")
            expect(p.locator("h1")).to_have_text("Monthly overview")
        self.assertEqual(p.evaluate("Object.keys(localStorage)"),["moneyreset-v1"])
        self.assertEqual(p.evaluate("localStorage.getItem('moneyreset-v1')"),"private-marker")

    def test_direct_routes(self):
        p=self.p
        for route,text in [('budget','Monthly limits'),('paycheck','A plan for payday'),('plus','Planned membership'),('unknown','Monthly overview')]:
            p.goto(BASE+"/index.html?preview="+route)
            expect(p.locator("h1")).to_have_text(text)
        for path in ['family-learning','academy-first-year','academy-independence']:
            p.goto(BASE+"/"+path+".html")
            expect(p.locator("#screens")).to_be_visible()
            expect(p.locator("h1")).to_have_text("Family learning")
        p.goto(BASE+"/welcome.html?utm_source=facebook")
        expect(p.locator("[data-waitlist]").first).to_have_attribute("href","waitlist.html?utm_source=facebook")
        p.get_by_text("Explore the free demo",exact=True).click()
        expect(p.locator("#screens")).to_be_visible()
        expect(p.locator("header [data-waitlist]")).to_have_attribute("href","waitlist.html?utm_source=facebook")

    def test_recovery_route(self):
        p=self.p
        p.route("**/beta.html",lambda r:r.fulfill(content_type="text/html",body="<main>Callback</main>"))
        p.goto(BASE+"/#type=recovery&access_token=dummy")
        expect(p.locator("main")).to_have_text("Callback")
        self.assertEqual(p.url,BASE+"/beta.html#type=recovery&access_token=dummy")

    def test_signed_out_beta(self):
        p=self.p
        p.goto(BASE+"/beta.html?preview=budget")
        expect(p.locator("#beta-access")).to_be_visible()
        expect(p.locator("main")).to_be_hidden()
        p.click("#beta-access button")
        expect(p.locator("#mr-account-input-email")).to_be_visible()
        expect(p.locator('[data-mode=signup]')).to_be_hidden()
        p.click("#mr-account-forgot")
        expect(p.locator("#mr-account-submit")).to_have_text("Send Reset Link")
        p.keyboard.press("Escape")
        expect(p.locator("#metrics")).to_be_hidden()

    def test_session_verification(self):
        p=self.p
        # Replace only the SDK with a deterministic fake. A local session alone cannot unlock the beta.
        p.route("**/beta-assets/supabase-2.117.1.js",lambda r:r.fulfill(content_type="text/javascript",body="""
          const events=[], user={id:'test',email_confirmed_at:'2026-12-01',email:'test@example.org'};
          let session=null, verified=false;
          window.supabase={createClient:()=>({auth:{
            onAuthStateChange(fn){events.push(fn)},
            async getSession(){return {data:{session}}},
            async getUser(){return {data:{user:verified?user:null}}},
            async signOut(){session=null;events.forEach(fn=>fn('SIGNED_OUT',null));return {}}
          },from(){return {
            select(){return this},eq(){return this},setHeader(){return this},
            async maybeSingle(){return {data:null}},insert(row){this.row=row;return this},
            async single(){return {data:{...this.row,revision:1,created_at:'2026-12-01T00:00:00Z'}}}
          }}})};
          window.verifyFixture=()=>{session={user,access_token:'fixture'};verified=true;events.forEach(fn=>fn('SIGNED_IN',session))};
        """))
        p.goto(BASE+"/beta.html")
        expect(p.locator("#beta-access")).to_be_visible()
        expect(p.locator("#metrics")).to_be_hidden()
        p.evaluate("verifyFixture()")
        expect(p.locator("#metrics")).to_be_visible()
        p.click("#beta-plan")
        p.click("#beta-expense")
        expect(p.locator("#mr5-amount")).to_be_visible()
        p.evaluate("window.moneyRebootAuthClient.auth.signOut()")
        expect(p.locator("#beta-access")).to_be_visible()
        expect(p.locator("#mr5-amount")).to_be_hidden()
        expect(p.locator("#metrics")).to_be_hidden()
