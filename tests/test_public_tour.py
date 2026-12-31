"""Run against the exact deployable site. Never submit real data or credentials."""
import os
import subprocess
import json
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
        self.p.route("**/money-reboot-live-billing/offer",lambda route:route.abort())
        self.errors=[]
        self.p.on("pageerror",lambda e:self.errors.append(str(e)))

    def tearDown(self):
        self.p.close()
        self.assertEqual(self.errors,[])

    def test_offer_and_safe_sharing(self):
        p=self.p
        p.set_viewport_size({"width":390,"height":844})
        seen=[]
        def offer(route):
            seen.append(route.request.method)
            route.fulfill(json={"foundingAvailable":len(seen)==1},headers={"Access-Control-Allow-Origin":"*"})
        p.route("**/money-reboot-live-billing/offer",offer)
        p.add_init_script("Object.defineProperty(navigator,'share',{value:payload=>window.testShare=payload})")
        p.goto(BASE+"/trial.html?utm_source=example&other=private")
        expect(p.locator("#offer")).to_contain_text("$2.99")
        expect(p.locator("#offer")).to_be_visible()
        expect(p.locator("#standard")).to_be_hidden()
        expect(p.locator("#request button")).to_be_in_viewport(ratio=1)
        p.locator(".example summary").click()
        expect(p.locator(".example details p")).to_contain_text("$35 short")
        p.locator("#share").click()
        self.assertEqual(p.evaluate("window.testShare.url"),"https://mymoneyreboot.com/trial.html")
        self.assertNotIn("private",p.evaluate("JSON.stringify(window.testShare)"))
        p.goto(BASE+"/trial.html",wait_until="networkidle")
        expect(p.locator("#offer")).to_be_hidden()
        expect(p.locator("#standard")).to_be_visible()
        p.goto(BASE+"/trial.html#activate="+"a"*64,wait_until="networkidle")
        expect(p.locator("#activate")).to_be_visible()
        expect(p.locator("#send")).to_be_hidden()
        expect(p.locator("#offer")).to_be_hidden()
        self.assertEqual(seen,["GET","GET"])
        p.unroute("**/money-reboot-live-billing/offer",offer)
        p.goto(BASE+"/trial.html",wait_until="networkidle")
        expect(p.locator("#offer")).to_be_hidden()
        expect(p.locator("#request")).to_be_visible()
        expect(p.locator("#standard")).to_be_visible()

    def test_public_facebook_follow(self):
        p=self.p
        p.set_viewport_size({"width":320,"height":740})
        requests=[]
        p.on("request",lambda r:requests.append(r.url))
        link=p.get_by_role("link",name="Follow Money Reboot on Facebook")
        for path in ("welcome.html","trial.html?example=payday&utm_source=private"):
            p.goto(BASE+"/"+path)
            expect(link).to_be_visible()
            expect(link).to_have_attribute("href","https://www.facebook.com/MoneyReboot")
            expect(link).to_have_attribute("rel","noopener noreferrer")
            expect(link).to_have_attribute("referrerpolicy","no-referrer")
            self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        self.assertFalse(any("facebook.com" in url for url in requests))
        p.goto(BASE+"/trial.html#activate="+"a"*64)
        expect(p.locator("#send")).to_be_hidden()
        expect(link).to_have_count(0)

    def test_payday_example(self):
        p=self.p
        p.set_viewport_size({'width':360,'height':740})
        p.add_init_script("Object.defineProperty(navigator,'share',{value:payload=>window.testShare=payload})")
        p.goto(BASE+'/trial.html?example=payday&utm_source=facebook&other=private')
        expect(p.locator('#payday')).to_be_visible()
        expect(p.locator('#request button')).to_be_in_viewport(ratio=1)
        for cost,answer in [(92,'$12 short'),(80,'$0 left'),(65,'$15 left')]:
            p.click(f'[data-cost="{cost}"]')
            expect(p.locator('#left')).to_have_text(answer)
            expect(p.locator('#sum')).to_have_text(f'$120 − $40 − ${cost}')
            expect(p.locator('[data-cost][aria-pressed=true]')).to_have_attribute('data-cost',str(cost))
        p.fill('#email','family@example.org')
        p.click('#share')
        self.assertEqual(p.evaluate('window.testShare.url'),'https://mymoneyreboot.com/trial.html?example=payday')
        self.assertNotRegex(p.evaluate('JSON.stringify(window.testShare)'),r'private|family@example|facebook')
        p.click('#swap-example')
        expect(p.locator('.example')).to_be_visible()
        expect(p.locator('#intro')).to_have_text('Will it fit this month?')
        p.click('#swap-example')
        expect(p.locator('#left')).to_have_text('$15 left')
        expect(p.locator('#email')).to_have_value('family@example.org')
        p.goto(BASE+'/trial.html?example=payday#activate='+'a'*64)
        expect(p.locator('#share')).to_be_hidden()
        expect(p.locator('#payday')).to_be_hidden()
        expect(p.locator('#activate')).to_be_visible()

    def test_signup_resend(self):
        p=self.p
        sent=[]
        def capture(r):
            sent.append(r.request.post_data_json)
            r.fulfill(json={'status':'requested' if len(sent)==1 else 'limited'},
                      headers={'Access-Control-Allow-Origin':'*'})
        p.route('**/functions/v1/money-reboot-trial',capture)
        p.add_init_script("const realNow=Date.now.bind(Date); window.delta=0; Date.now=()=>realNow()+window.delta")
        p.goto(BASE+'/trial.html?example=payday')
        p.fill('#email','family@example.org')
        p.check('#age')
        p.click('#request button')
        resend=p.locator('#resend')
        expect(resend).to_be_visible()
        expect(resend).to_be_disabled()
        resend.dispatch_event('click')
        p.evaluate('window.delta=121000')
        expect(resend).to_be_enabled()
        self.assertEqual(len(sent),1)
        resend.evaluate('el=>{el.click();el.click()}')
        expect(p.locator('#status')).to_contain_text('Please wait')
        self.assertEqual(sent,[{'action':'request','email':'family@example.org','website':'','adult':True}]*2)
        expect(resend).to_be_disabled()
        self.assertNotIn('family@example.org',p.evaluate('JSON.stringify([location.href,localStorage,sessionStorage,document.body.innerText])'))
        p.click('#edit-email')
        expect(p.locator('#age')).not_to_be_checked()
        expect(p.locator('#payday')).to_be_visible()
        p.evaluate("window.dispatchEvent(new Event('pagehide'))")
        expect(p.locator('#email')).to_have_value('')

    def test_signup_logo_has_transparent_background(self):
        self.p.goto(BASE+"/trial.html")
        logo=self.p.locator('header img[alt="Money Reboot home"]')
        expect(logo).to_be_visible()
        transparent,solid=logo.evaluate("""async img => {
            await img.decode();
            const canvas=document.createElement('canvas');
            const w=canvas.width=img.naturalWidth, h=canvas.height=img.naturalHeight;
            const ctx=canvas.getContext('2d');
            ctx.drawImage(img,0,0);
            const pixels=ctx.getImageData(0,0,w,h).data;
            let clear=0, opaque=0;
            for(let i=3;i<pixels.length;i+=4){
                if(pixels[i]===0) clear++;
                // Allow the few levels of alpha variation in the artwork.
                if(pixels[i]>=250) opaque++;
            }
            return [clear/(w*h),opaque/(w*h)];
        }""")
        # Catch both a flattened backdrop and a faded or blank foreground.
        self.assertGreater(transparent,0.4)
        self.assertGreater(solid,0.3)

    def test_tour(self):
        p=self.p
        p.goto(BASE+"/")
        p.evaluate("localStorage.setItem('moneyreset-v1','private-marker')")
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":820})
            p.goto(BASE+"/?utm_source=instagram")
            expect(p.locator(".invite .cta")).to_have_attribute("href","trial.html?utm_source=instagram")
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

    def test_narrow_demo_header_with_wide_system_font(self):
        p=self.p
        p.set_viewport_size({"width":320,"height":640})
        p.goto(BASE+"/")
        p.add_style_tag(content='body{font-family:"DejaVu Sans",system-ui}')
        expect(p.get_by_role("link",name="Sign in",exact=True)).to_be_in_viewport(ratio=1)
        expect(p.locator(".bar .cta")).to_be_in_viewport(ratio=1)
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        self.assertTrue(p.evaluate("document.querySelector('.bar .cta').getBoundingClientRect().right<=document.querySelector('.bar').getBoundingClientRect().right+1"))

    def test_legal_pages(self):
        p=self.p
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":820})
            p.goto(BASE+"/welcome.html")
            p.locator('footer a[href="terms.html"]').click()
            for path,title in (("terms","Subscription terms"),("privacy","Member privacy")):
                expect(p.locator("h1")).to_have_text(title)
                expect(p.locator("nav a[aria-current=page]")).to_have_text(title)
                expect(p.locator("link[rel=canonical]")).to_have_attribute("href",f"https://mymoneyreboot.com/{path}.html")
                expect(p.locator("time")).to_be_visible()
                expect(p.locator("main")).not_to_contain_text("Draft")
                expect(p.locator('header a[href="mailto:support@mymoneyreboot.com"]')).to_be_visible()
                self.assertEqual(p.locator('script,form,iframe').count(),0)
                self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
                self.assertTrue(p.evaluate("""[...document.querySelectorAll('a[href^="#"]')].every(a=>document.getElementById(a.hash.slice(1)))"""))
                if path=="terms":
                    expect(p.locator("#terms-renewal")).to_contain_text("$6.99 USD per month, plus applicable tax")
                    expect(p.locator("#terms-refunds")).to_contain_text("correct duplicate charges")
                    p.locator('nav a[href="privacy.html"]').click()
                else:
                    expect(p.locator("#privacy-choices")).to_contain_text("Open saved plan tools")
                    p.locator('a[href="terms.html#terms-cancel"]').click()
                    expect(p.locator('#terms-cancel')).to_be_in_viewport()
                    expect(p.locator('#terms-cancel')).to_contain_text("Manage billing")
            p.locator('footer a[href="preview-privacy.html#waitlist"]').click()
            expect(p.locator('#waitlist')).to_be_in_viewport()
        p.goto(BASE+"/app.html")
        for path in ("terms","privacy"):
            link=p.locator(f'#beta-access a[href="{path}.html"]')
            expect(link).to_be_visible()
            expect(link).to_have_attribute("rel","noopener noreferrer")

    def test_early_access_preview(self):
        p=self.p
        p.route("**/functions/v1/money-reboot-waitlist",lambda r:r.fulfill(json={"status":"ready"},headers={"Access-Control-Allow-Origin":"*"}))
        for width in (320,390,1366):
            p.set_viewport_size({"width":width,"height":810})
            p.goto(BASE+"/waitlist.html?manage=1&utm_source=instagram&utm_campaign=private")
            expect(p.locator("form")).to_be_visible()
            p.locator('header a[href^="index.html"]').click()
            self.assertEqual(p.url,BASE+"/index.html?preview=paycheck&utm_source=instagram")
            expect(p.locator(".hero")).to_contain_text("$200")
            p.locator(".pricing-link").click()
            self.assertEqual(p.url,BASE+"/welcome.html?utm_source=instagram#pricing")
            expect(p.locator("#pricing")).to_contain_text("First 100 paying families",ignore_case=True)
            expect(p.locator("#founding")).to_contain_text("$2.99")
            expect(p.locator("#pricing")).to_contain_text("Regular plans")
            expect(p.locator("#pricing")).to_contain_text("Bank connections are off.")
            self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
            p.get_by_text("Compare Plus features",exact=True).click()
            expect(p.locator("#content")).to_contain_text("manual entry")
            expect(p.locator("#content")).to_contain_text("Plus + Family · $2.99/month")
            p.locator('#content a[href="#review"]').click()
            expect(p.locator("#guide")).to_contain_text("Planned for Plus")
            expect(p.locator("#guide")).to_contain_text("Bank connections are off")
            expect(p.locator("form,button,input,textarea,[contenteditable]")).to_have_count(0)
            p.locator(".invite .cta").click()
            self.assertEqual(p.url,BASE+"/trial.html?utm_source=instagram")
            expect(p.locator("#email")).to_be_empty()
            expect(p.locator("#age")).not_to_be_checked()
        p.goto(BASE+"/waitlist.html?utm_source=unlisted#confirm=private")
        expect(p.locator("#act")).to_be_visible()
        expect(p.locator('header a[href^="index.html"]')).to_have_attribute("href","index.html?preview=paycheck")
        p.goto(BASE+"/index.html?utm_source=unlisted#transactions")
        expect(p.locator('.plans')).to_have_attribute('href','welcome.html?utm_source=other#pricing')
        p.locator('#content a[href="#budget"]').click()
        expect(p.locator(".meter").filter(has_text="Food")).to_contain_text("$180 left")

    def test_share_links(self):
        for route in ("/","/welcome.html","/payday-checklist.html","/trial.html"):
            self.p.goto(BASE+route)
            canonical="https://mymoneyreboot.com"+route
            expect(self.p.locator('link[rel="canonical"]')).to_have_attribute("href",canonical)
            expect(self.p.locator('meta[property="og:url"]')).to_have_attribute("content",canonical)
            expect(self.p.locator('meta[property="og:image"]')).to_have_attribute("content","https://mymoneyreboot.com/brand/social-preview.jpg")

    def test_direct_routes(self):
        p=self.p
        for route,text in [('budget','Monthly limits'),('paycheck','A plan for payday'),('plus','Membership options'),('unknown','Monthly overview')]:
            p.goto(BASE+"/index.html?preview="+route)
            expect(p.locator("h1")).to_have_text(text)
        for path in ['family-learning','academy-first-year','academy-independence']:
            p.goto(BASE+"/"+path+".html")
            expect(p.locator("#screens")).to_be_visible()
            expect(p.locator("h1")).to_have_text("Family learning")
        p.goto(BASE+"/welcome.html?utm_source=facebook")
        expect(p.locator('a[href^="trial.html"]').first).to_have_attribute("href","trial.html?utm_source=facebook")
        p.get_by_text("Explore the free demo",exact=True).click()
        expect(p.locator("#screens")).to_be_visible()
        expect(p.locator(".invite .cta")).to_have_attribute("href","trial.html?utm_source=facebook")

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

    def returning_member(self):
        self.p.locator('html:not([data-locked]) #beta-home').wait_for(timeout=16000)
        expect(self.p.locator('#beta-plan')).to_be_enabled(timeout=12000)
        expect(self.p.locator('#first-plan')).to_have_count(0)

    def new_member(self):
        self.fixture()
        # Keep WebKit's scoped app worker from bypassing the SDK fixture on reload.
        self.p.add_init_script('''window.newAccount=true;
            Object.defineProperty(navigator, 'serviceWorker',{value:{register:async()=>({})}})''')
        self.flags=[]
        def complete(r):
            self.flags.append(r.request.post_data_json)
            r.fulfill(json={'id':'test','user_metadata':{'mr_intro_complete':True}},headers={'Access-Control-Allow-Origin':'*'})
        self.p.route('**/auth/v1/user',complete)

    def choose(self, goal):
        p=self.p
        p.locator('#fp-choices input[value="'+goal+'"]').check(timeout=20000)
        p.click('#fp-next')
        expect(p.locator('#fp-choices')).to_have_count(0)

    def fixture(self):
        payload=subprocess.check_output(['node','scripts/workspace-release.mjs'],text=True)
        self.p.add_init_script('window.fixtureSource='+json.dumps(json.loads(payload)['source'])+';')

        p=self.p
        p.route("**/functions/v1/money-reboot-live-billing",lambda r:r.fulfill(json={"state":"closed","manage":False},headers={"Access-Control-Allow-Origin":"*"}))
        # Replace only the SDK with a deterministic fake. A local session alone cannot unlock the beta.
        p.route("**/beta-assets/supabase-2.117.1.js",lambda r:r.fulfill(content_type="text/javascript",body="""
          const events=[], user={id:'test',email_confirmed_at:'2026-12-01',email:'test@example.org'};
          if(window.newAccount)user.created_at='2027-01-01T01:00:00Z';
          if(window.didWelcome)user.user_metadata={mr_intro_complete:true};
          let session=null, verified=false;
          if(sessionStorage.getItem('fixtureOwner')==='founding'){
            window.fixtureTier='founding';session={user,access_token:'fixture'};verified=true;
          }
          window.supabase={createClient:()=>({auth:{
            onAuthStateChange(fn){events.push(fn)},
            async getSession(){return {data:{session}}},
            async getUser(){return {data:{user:verified?user:null}}},
            async signOut(){session=null;events.forEach(fn=>fn('SIGNED_OUT',null));return {}}
          },async rpc(name,args){
            if(name==='mr_trial_state')return {data:window.trialStatus?{state:window.trialStatus}:null};
            if(name!=='money_reboot_workspace_access')return {error:true};
            if(window.fixtureTier==='error')throw Error('unavailable');
            if(!window.fixtureTier)return {data:null};
            return {data:{tier:window.fixtureTier,owner:user.id,trial:window.fixtureTier==='trial'?{state:window.trialStatus||'trial',ends_at:'2030-01-01T00:00:00Z',checkout_open:false}:null,ttl:window.fixtureTtl||60,source:window.fixtureSource}};
          },from(table){if(window.planStore&&table==='money_reboot_documents')return window.planStore(user.id);return {
            select(){return this},eq(k,v){if(k==='revision')this.rev=v;return this},setHeader(){return this},
            update(row){this.patch=row;(window.updates??=[]).push(row);return this},
            async maybeSingle(){
              if(!this.patch)return {data:null};
              if(window.holdUpdate)await window.holdUpdate;
              if(window.rejectUpdate)return {error:true};
              if(window.conflict)return {data:null};
              return {data:{user_id:user.id,revision:this.rev+1,created_at:'2026-12-01T00:00:00Z'}}
            },insert(row){this.row=row;(window.fixtureWrites??=[]).push(row);return this},
            async single(){if(window.fixtureFailCreate)return {error:true};return {data:{...this.row,revision:1,created_at:'2026-12-01T00:00:00Z'}}}
          }}})};
          window.verifyFixture=(tier='beta',id='test')=>{user.id=id;window.fixtureTier=tier;session={user,access_token:'fixture'};verified=true;events.forEach(fn=>fn('SIGNED_IN',session))};
        """))
    def test_trial_link_and_setup(self):
        p=self.p
        sent=[]
        def capture(r):
            sent.append(r.request.post_data_json)
            r.fulfill(json={"status":"requested" if sent[-1]['action']=='request' else 'expired'},
                      headers={"Access-Control-Allow-Origin":"*"})
        p.route('**/functions/v1/money-reboot-trial',capture)
        p.set_viewport_size({"width":320,"height":820})
        p.goto(BASE+'/trial.html')
        expect(p.locator('#request')).to_be_visible()
        self.assertTrue(p.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        p.fill('#email','member@example.org')
        p.click('#request button')
        self.assertFalse(sent)
        p.check('#age')
        p.click('#request button')
        expect(p.locator('#heading')).to_have_text('Check your inbox')
        self.assertEqual(len(sent),1)
        # Mobile mail clients can reuse the exact same signup tab.
        p.goto(BASE+'/trial.html#activate='+'b'*64)
        expect(p.locator('#activate')).to_be_visible()
        self.assertEqual(p.url,BASE+'/trial.html')
        self.assertEqual(len(sent),1)
        p.fill('#pass','a long fictional password')
        p.fill('#confirm','a long fictional password')
        p.check('#reveal')
        for field in ('#pass','#confirm'):
            expect(p.locator(field)).to_have_attribute('type','text')
        p.uncheck('#reveal')
        for field in ('#pass','#confirm'):
            expect(p.locator(field)).to_have_attribute('type','password')
        p.click('#activate button')
        self.assertEqual(len(sent),1)
        p.check('#agree')
        p.click('#activate button')
        expect(p.locator('#heading')).to_have_text('This link has expired')
        self.assertEqual(sent[-1],{'action':'activate','token':'b'*64})
        expect(p.locator('#again')).to_be_visible()
        expect(p.locator('#pass')).to_have_value('')

    def test_setup_link_replacement(self):
        p=self.p
        p.goto(BASE+'/trial.html#activate='+'a'*64)
        expect(p.locator('#activate')).to_be_visible()
        p.fill('#pass','fictional passphrase one')
        p.check('#agree')
        p.check('#reveal')
        p.goto(BASE+'/trial.html#activate='+'c'*64)
        expect(p).to_have_url(BASE+'/trial.html')
        expect(p.locator('#activate')).to_be_visible()
        expect(p.locator('#pass')).to_have_value('')
        expect(p.locator('#pass')).to_have_attribute('type','password')
        expect(p.locator('#agree')).not_to_be_checked()
        expect(p.locator('#reveal')).not_to_be_checked()
        p.goto(BASE+'/trial.html#activate=broken')
        expect(p.locator('#heading')).to_have_text('Invalid setup link')
        expect(p).to_have_url(BASE+'/trial.html')

    def test_trial_grant_and_family(self):
        p=self.p
        self.fixture()
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('trial')")
        self.returning_member()
        expect(p.locator('#trial-info')).to_contain_text('Plus + Family')
        expect(p.locator('#trial-info')).to_contain_text('Free until')
        expect(p.locator('#family-trial')).to_have_attribute("href","family-learning.html?access=trial")
        p.get_by_text('Practice bank review',exact=True).click()
        p.get_by_text('Match to existing purchase').click()
        expect(p.locator('#plus-sheet')).to_contain_text("Matched once")
        p.keyboard.press('Escape')
        self.assertEqual(p.evaluate("window.moneyRebootApp.snapshot().tx"),[])
        expect(p.locator('#beta-plan')).to_be_enabled()
        p.click('#beta-plan')
        p.get_by_text("What if?",exact=True).click()
        p.locator('#plus-sheet input').first.fill('100')
        expect(p.locator('#plus-sheet')).to_contain_text('$600')
        p.keyboard.press("Escape")
        p.evaluate("window.trialStatus='extended';verifyFixture('trial')")
        expect(p.locator('#trial-info')).to_contain_text("extended until checkout opens")
        p.evaluate("window.trialStatus='ended';verifyFixture(null)")
        expect(p.locator('#trial-info')).to_have_count(0)
        expect(p.locator('#beta-access')).to_be_visible()
        p.evaluate("window.trialStatus='ended';verifyFixture(null)")
        expect(p.locator('#beta-access h1')).to_have_text('Your free trial has ended')
        expect(p.locator('#beta-access')).to_contain_text("Your saved plan is still here")
        expect(p.locator('#metrics')).to_have_count(0)
        p.evaluate("verifyFixture('basic')")
        expect(p.locator('#metrics')).to_be_visible()
        expect(p.locator('#trial-info')).to_have_count(0)
        expect(p.locator('#family-trial')).to_have_count(0)

    def test_founding_family(self):
        p=self.p
        self.fixture()
        p.set_viewport_size({"width":375,"height":820})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('founding')")
        self.returning_member()
        expect(p.locator('#trial-info')).to_contain_text('Plus + Family · Founding family')
        expect(p.locator('#trial-info')).not_to_contain_text('Free until')
        expect(p.locator('#family-trial')).to_be_visible()
        p.evaluate("sessionStorage.setItem('fixtureOwner','founding')")
        p.goto(BASE+'/family-learning.html?access=trial')
        expect(p.locator('html')).not_to_have_attribute("data-locked","")
        self.assertIn('family-learning.html',p.url)
        expect(p.locator('h1').first).to_be_visible()
        p.goto(BASE+'/welcome.html#founding')
        expect(p.locator('#founding')).to_contain_text('$35.88')
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))

    def test_founder_bank_access(self):
        p=self.p
        self.fixture()
        p.set_viewport_size({'width':375,'height':812})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('founding')")
        self.returning_member()
        bank=p.get_by_role('button',name='Bank connections',exact=True)
        sheet=p.locator('#plus-sheet')
        bank.click()
        expect(sheet).to_contain_text('Live bank linking is off')
        cash=sheet.get_by_text('Check cash until payday')
        expect(cash).to_be_disabled()
        p.keyboard.press('Escape')
        p.click('#beta-plan')
        expect(p.locator('.coach-launch')).to_be_enabled()
        before=p.evaluate('moneyRebootApp.snapshot()')
        calls=[]
        p.on('request',lambda r:calls.append(r.url))
        p.click('[data-tab=more]')
        bank.click()
        expect(cash).to_be_enabled()
        self.assertTrue(sheet.evaluate('e=>e.scrollWidth<=e.clientWidth'))
        sheet.get_by_text('Try a sample connection').click()
        sheet.get_by_text('Match to existing purchase').click()
        sheet.get_by_text('Include in practice budget').first.click()
        expect(sheet).to_contain_text('$498.50')
        sheet.get_by_text('Include in practice budget').last.click()
        sheet.get_by_text('Check the sample budget').click()
        expect(sheet).to_contain_text('$3.90 over')
        expect(sheet).to_contain_text('count once')
        sheet.get_by_text('Disconnect sample').click()
        sheet.get_by_text('Try a sample connection').click()
        expect(sheet).not_to_contain_text('$498.50')
        sheet.get_by_text('Disconnect sample').click()
        cash.click()
        expect(sheet.get_by_label('Cash available today')).to_be_visible()
        p.get_by_label('Question about this month').fill('What is my checking account balance?')
        sheet.get_by_role('button',name='Ask about my plan').click()
        expect(sheet.locator('.coach-card')).to_contain_text('No live bank connection')
        p.keyboard.press('Escape')
        expect(sheet).to_be_empty()
        self.assertFalse(calls)
        self.assertEqual(before,p.evaluate('moneyRebootApp.snapshot()'))

    def test_reboot_assistant(self):
        p=self.p
        self.fixture()
        p.set_viewport_size({'width':390,'height':844})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('founding')")
        self.returning_member()
        launch=p.locator('.coach-launch')
        expect(launch).to_be_disabled()
        p.click('#beta-plan')
        expect(launch).to_be_enabled()
        p.evaluate("""() => {
          const m=document.querySelector('#month').value;
          data.tx=[{amount:4200,type:'Income',date:m+'-01',category:'Other',name:'Job'},
                   {amount:4090,type:'Expense',date:m+'-02',category:'Food',name:'Example'}];
          data.bills=[{id:'today',day:new Date().getDate(),amount:19.88,recurrence:'monthly',name:'Phone'}];
          render()
        }""")
        before=p.evaluate("window.moneyRebootApp.snapshot()")
        launch.click()
        sheet=p.locator('#plus-sheet')
        answer=sheet.locator('.coach-card')
        expect(answer).to_contain_text('$110 left')
        expect(answer).to_contain_text('$19.88 due')
        calls=[]
        p.on('request',lambda r:calls.append(r.url))
        def ask(text):
            box=p.get_by_label('Question about this month')
            box.fill(text)
            box.press('Enter')
        ask('Can we afford soccer at $65 a month for 4 months?')
        expect(answer).to_contain_text('$260')
        ask('And $80 for cleats?')
        expect(answer).to_contain_text('How often')
        p.get_by_text('Just once',exact=True).click()
        expect(answer).to_contain_text('$35 short')
        expect(answer).to_contain_text('$340')
        expect(answer).to_contain_text('$45 left')
        expect(sheet.locator('.coach-chart>div')).to_have_count(4)
        for width in [320,390,1366]:
            p.set_viewport_size({'width':width,'height':812})
            self.assertTrue(sheet.evaluate('e=>e.scrollWidth<=e.clientWidth'))
        sheet.get_by_text('Undo last change').click()
        expect(answer).to_contain_text('$260')
        sheet.get_by_text('Start over').click()
        expect(sheet).not_to_contain_text('cleats')
        sheet.get_by_text('Check a purchase').click()
        sheet.get_by_label('Cost per payment').fill('65')
        sheet.get_by_label('Monthly payments').fill('4')
        sheet.get_by_text('Check the cost').click()
        expect(answer).to_contain_text('$45 left')
        ask('How much can I spend until tomorrow?')
        sheet.get_by_label('Cash available today').fill('95.01')
        sheet.get_by_label('Keep untouched').fill('20')
        sheet.get_by_text('Check my cash').click()
        expect(answer).to_contain_text('$55.13 left')
        p.set_viewport_size({'width':390,'height':844})
        ask('Can we spend $180 before tomorrow?')
        expect(sheet.get_by_label('Purchase to check')).to_have_value('180')
        sheet.get_by_label('Cash available today').fill('300')
        sheet.get_by_label('Keep untouched').fill('100')
        sheet.get_by_label('Other pending charges').fill('28.12')
        sheet.get_by_text('Check my cash').click()
        expect(answer).to_contain_text('$28 short after the purchase')
        expect(answer).to_contain_text('$152 left before the purchase')
        if os.getenv('MONEY_REMINDER_SHOTS'):
            p.screenshot(path=os.environ['MONEY_REMINDER_SHOTS']+'/purchase.png')
        ask('My week')
        expect(answer).to_contain_text('Based on your entries through today')
        ask('private example <img src=x onerror=alert(1)>')
        expect(sheet.locator('img')).to_have_count(0)
        self.assertFalse(calls)
        self.assertEqual(before,p.evaluate("window.moneyRebootApp.snapshot()"))
        self.assertFalse(p.evaluate("""[localStorage,sessionStorage].some(store=>JSON.stringify(store).includes('cleats'))"""))
        p.keyboard.press('Escape')
        expect(sheet).to_be_empty()
        launch.click()
        expect(sheet).not_to_contain_text('private example')
        ask("What if I add $125 monthly?")
        p.evaluate("document.querySelector('#month').dispatchEvent(new Event('change'))")
        expect(sheet).to_be_empty()
        p.set_viewport_size({'width':390,'height':844})
        p.click('[data-tab=more]')
        p.get_by_text('Guided insights',exact=True).click()
        expect(sheet).to_contain_text('Money Momentum')
        ask("What if I spend $45 less each month?")
        expect(answer).to_contain_text('$155 left')
        with p.expect_navigation(wait_until='load',timeout=9000):
            p.evaluate("verifyFixture('basic')")
        expect(sheet).to_have_count(0)

    def test_reboot_tiers(self):
        self.fixture()
        p=self.p
        for tier in ['trial','plus','basic']:
            p.goto(BASE+'/app.html')
            p.evaluate('(tier)=>verifyFixture(tier)',tier)
            self.returning_member()
            expect(p.locator('#beta-plan')).to_be_enabled()
            p.click('#beta-plan')
            expect(p.get_by_role('button',name='Bank connections',exact=True)).to_have_count(0)
            if tier=='basic':
                expect(p.locator('.coach-launch')).to_have_count(0)
            else:
                p.locator('.coach-launch').click()
                expect(p.locator('.coach-card')).to_contain_text('Enter take-home pay')
                p.get_by_label('Question about this month').fill('My account number is 123456789')
                p.get_by_role('button',name='Ask about my plan').click()
                expect(p.locator('#plus-sheet')).not_to_contain_text('123456789')
                p.keyboard.press('Escape')
                expect(p.locator('#plus-sheet')).to_be_empty()

    def test_member_home_screen(self):
        p=self.p
        p.set_viewport_size({'width':360,'height':720})
        self.fixture()
        p.add_init_script("""Object.defineProperty(navigator,'userAgent',{value:'iPhone AppleWebKit Version/18 Safari/605.1'})""")
        p.goto(BASE+'/app.html#install')
        sheet=p.locator('#pocket-setup')
        expect(sheet).to_be_visible()
        expect(sheet).to_contain_text('Share')
        expect(sheet).to_contain_text('Open as Web App')
        expect(p).to_have_url(BASE+'/app.html')
        expect(p.locator('main')).to_be_hidden()
        expect(p.locator('#metrics')).to_have_count(0)
        expect(p.locator('link[rel=apple-touch-icon]')).to_have_attribute('sizes','180x180')
        manifest=p.evaluate("fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json())")
        self.assertEqual(manifest['start_url'],'/app.html')
        self.assertEqual(manifest['display'],'standalone')
        for item in manifest['icons']:
            size=p.evaluate("""url=>new Promise(resolve=>{ const img=new Image();
                img.onload=()=>resolve(img.naturalWidth+'x'+img.naturalHeight);
                img.onerror=()=>resolve('missing');img.src=url })""",item['src'])
            self.assertEqual(size,item['sizes'])
        p.keyboard.press('Escape')
        pin=p.locator('#beta-access .pocket-pin')
        p.evaluate("""() => {
          const e=new Event('beforeinstallprompt',{cancelable:true});
          window.requests=0;e.prompt=async()=>window.requests++;
          e.userChoice=Promise.resolve({outcome:'dismissed'});
          window.dispatchEvent(e);
        }""")
        pin.click()
        self.assertEqual(p.evaluate('window.requests'),0)
        p.click('#pocket-install')
        self.assertEqual(p.evaluate('window.requests'),1)
        expect(p.locator('#pocket-install')).to_be_hidden()
        p.evaluate("window.dispatchEvent(new Event('appinstalled'))")
        expect(pin).to_be_hidden()
        expect(sheet).to_be_hidden()
        p.goto(BASE+'/app.html?billing=success#install')
        expect(sheet.locator('.pocket-link span')).to_have_text(BASE+'/app.html')
        self.assertNotIn('billing=success',sheet.inner_text())
        p.add_init_script("Object.defineProperty(navigator,'standalone',{value:true})")
        p.goto(BASE+'/app.html#install')
        expect(pin).to_be_hidden()
        expect(sheet).to_have_count(0)

    def test_signup_correction_and_password_help(self):
        p=self.p
        p.set_viewport_size({'width':360,'height':740})
        sent=[]
        def capture(r):
            sent.append(r.request.post_data_json)
            r.fulfill(json={'status':'requested'},headers={'Access-Control-Allow-Origin':'*'})
        p.route('**/functions/v1/money-reboot-trial',capture)
        p.goto(BASE+'/trial.html')
        p.fill('#email','family@example.org')
        p.check('#age')
        p.click('#request button')
        expect(p.locator('#inbox')).to_contain_text('Start your free Money Reboot trial')
        expect(p.locator('#recipient')).to_have_text('f•••y@example.org')
        self.assertNotIn('family@example.org',p.locator('body').inner_text())
        self.assertNotIn('family@example.org',p.evaluate('JSON.stringify([location.href,localStorage,sessionStorage])'))
        p.click('#edit-email')
        expect(p.locator('#email')).to_have_value('family@example.org')
        expect(p.locator('#age')).not_to_be_checked()
        p.check('#age')
        p.click('#request button')
        expect(p.locator('#status')).to_contain_text('two minutes')
        self.assertEqual(len(sent),1)
        p.fill('#email','family@example.com')
        p.click('#request button')
        expect(p.locator('#recipient')).to_contain_text('@example.com')
        self.assertEqual([s['email'] for s in sent],['family@example.org','family@example.com'])
        p.goto(BASE+'/trial.html#activate='+'a'*64)
        expect(p.locator('#inbox')).to_be_hidden()
        p.fill('#pass','12345678901234')
        expect(p.locator('#hint')).to_contain_text('1 more character')
        p.fill('#pass','123456789012345')
        p.fill('#confirm','123456789012349')
        p.check('#agree')
        p.click('#activate button')
        expect(p.locator('#match')).to_contain_text('don’t match')
        expect(p.locator('#pass')).to_have_attribute('type','password')
        p.fill('#confirm','123456789012345')
        expect(p.locator('#match')).to_contain_text('Passwords match')
        self.assertEqual(len(sent),2)

    def test_required_goal_once_per_account(self):
        p=self.p
        self.new_member()
        p.set_viewport_size({'width':375,'height':812})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('trial')")
        expect(p.locator('#fp-choices')).to_be_visible(timeout=15000)
        expect(p.locator('#fp-choices :checked')).to_have_count(0)
        expect(p.locator('#fp-skip,#fp-manual')).to_have_count(0)
        expect(p.locator('#fp-next')).to_be_disabled()
        p.keyboard.press('Escape')
        p.keyboard.press('Enter')
        expect(p.locator('#fp-choices')).to_be_visible()
        self.assertFalse(self.flags)
        self.choose('goal')
        self.assertEqual(self.flags,[{'data':{'mr_intro_complete':True}}])
        self.assertFalse(p.evaluate('!!window.fixtureWrites'))
        p.click('#fp-manual')
        expect(p.locator('#first-plan')).to_have_count(0)
        p.evaluate("verifyFixture('trial')")
        expect(p.locator('#beta-plan')).to_be_enabled()
        expect(p.locator('#first-plan')).to_have_count(0)
        # Emulate the same account on a clean device, without any workspace.
        p.goto('about:blank')
        p.add_init_script('window.didWelcome=true')
        p.goto(BASE+'/app.html')
        p.wait_for_function("typeof window.verifyFixture==='function'")
        p.evaluate("verifyFixture('trial')")
        self.returning_member()
        expect(p.locator('#beta-plan')).to_be_enabled()
        p.click('#beta-plan')
        expect(p.locator('#first-plan')).to_have_count(0)
        self.assertEqual(len(self.flags),1)

    def test_goal_completion_retry(self):
        self.new_member()
        p=self.p
        p.route('**/auth/v1/user',lambda r:r.abort(),times=1)
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('trial')")
        p.locator('#fp-choices input[value=debt]').check(timeout=15000)
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('try again')
        p.keyboard.press('Escape')
        expect(p.locator('#fp-choices')).to_be_visible()
        self.choose('debt')
        expect(p.locator('#fp-title')).to_contain_text('debt')
        self.assertFalse(p.evaluate('!!window.fixtureWrites'))

    def test_goal_starters(self):
        self.new_member()
        p=self.p
        p.set_viewport_size({'width':375,'height':812})
        for kind,name,primary,extra,headline,selector in [
          ('goal','Car repairs','1000','215.98','$784.02 to go','#goals'),
          ('debt','Car loan','1200','12','$1,200.00 owed','#debts'),
          ('bills','Internet','71.50','31','$71.50 monthly','#ess-bills-page')]:
            with self.subTest(goal=kind):
                p.goto('about:blank')
                p.goto(BASE+'/app.html')
                p.wait_for_function("typeof window.verifyFixture==='function'")
                p.evaluate("verifyFixture('trial')")
                self.choose(kind)
                p.fill('#fp-name',name)
                p.fill('#fp-amount',primary)
                p.fill('#fp-extra','-5')
                p.click('#fp-next')
                expect(p.locator('#fp-extra')).to_have_attribute('aria-invalid','true')
                p.fill('#fp-extra',extra)
                expect(p.locator('#fp-total')).to_have_text(headline)
                self.assertFalse(p.evaluate('!!window.fixtureWrites'))
                p.click('#fp-next')
                expect(p.locator('#first-plan[data-step="5"]')).to_be_visible()
                writes=p.evaluate('window.fixtureWrites')
                self.assertEqual(len(writes),1)
                plan=writes[0]['payload']
                self.assertEqual(plan['tx'],[])
                self.assertEqual(plan[kind][0]['name'],name)
                self.assertEqual(plan[kind][0][{'goal':'target','debt':'balance','bills':'amount'}[kind]],float(primary))
                self.assertEqual(plan[kind][0][{'goal':'saved','debt':'apr','bills':'day'}[kind]],float(extra))
                p.click('#fp-next')
                expect(p.locator(selector)).to_be_visible()
                expect(p.locator(selector)).to_contain_text(name)
                self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))

    def test_quick_limit_only_and_repeat_preview(self):
        self.new_member()
        p=self.p
        p.set_viewport_size({'width':390,'height':844})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('trial')")
        self.choose('quick')
        p.fill('#fp-limit','0')
        p.click('#fp-next')
        expect(p.locator('#fp-limit')).to_have_attribute('aria-invalid','true')
        p.fill('#fp-limit','1,020.25')
        p.press('#fp-limit','Enter')
        expect(p.locator('#fp-cost')).to_be_focused()
        p.fill('#fp-cost','20.251')
        p.click('#fp-next')
        expect(p.locator('#fp-cost')).to_have_attribute('aria-invalid','true')
        p.fill('#fp-cost','21.35')
        p.press('#fp-cost','Enter')
        expect(p.locator('#fp-total')).to_have_text('$998.90 left')
        p.check('#fp-paid')
        p.select_option('#fp-category','Transport')
        expect(p.locator('#fp-paid')).not_to_be_checked()
        p.check('#fp-paid')
        p.fill('#fp-cost','1050.50')
        expect(p.locator('#fp-paid')).not_to_be_checked()
        expect(p.locator('#fp-total')).to_have_text('$30.25 over')
        expect(p.locator('#fp-next')).to_have_text('Save budget only')
        expect(p.locator('#fp-next')).to_be_in_viewport(ratio=1)
        self.assertFalse(p.evaluate('!!window.fixtureWrites'))
        self.assertNotIn('1050.50',p.evaluate('JSON.stringify([location.href,localStorage,sessionStorage])'))
        month=p.locator('#month').input_value()
        p.click('#fp-next')
        expect(p.locator('#fp-copy')).to_contain_text('No purchases recorded')
        self.assertEqual(len(p.evaluate('fixtureWrites')),1)
        plan=p.evaluate('fixtureWrites[0].payload')
        self.assertEqual(plan['budget'],{month:{'Transport':1020.25}})
        self.assertEqual(plan['tx'],[])
        p.click('#fp-next')
        expect(p.locator('#budget select')).to_have_value('Transport')
        expect(p.locator('#purchase-check summary')).to_contain_text('Transport · $1,020.25 left')
        p.click('#purchase-check summary')
        p.fill('#purchase-check input','1020.25')
        expect(p.locator('#purchase-check output')).to_contain_text('$0.00 left')
        p.fill('#purchase-check input','1,020.26')
        expect(p.locator('#purchase-check output')).to_contain_text('$0.01 over')
        self.assertFalse(p.evaluate('moneyRebootCloud.betaState().dirty || !!window.updates'))
        self.assertEqual(p.evaluate('data.tx.length'),0)
        p.evaluate("document.querySelector('#month').value='2001-02';render()")
        expect(p.locator('#purchase-check')).to_be_hidden()
        expect(p.locator('#purchase-check input')).to_have_value('')
        self.assertNotIn('Transport',p.locator('#purchase-check').text_content())

    def test_quick_record_and_budget_update(self):
        self.new_member()
        p=self.p
        p.set_viewport_size({'width':320,'height':620})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('trial')")
        self.choose('quick')
        p.fill('#fp-limit','400')
        p.fill('#fp-cost','86.25')
        p.check('#fp-paid')
        month=p.locator('#month').input_value()
        p.fill('#fp-date','2001-01-01')
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('date this month')
        self.assertFalse(p.evaluate('!!window.fixtureWrites'))
        p.fill('#fp-date',month+'-01')
        p.evaluate("document.querySelector('#fp-next').click();document.querySelector('#fp-next').click()")
        expect(p.locator('#fp-copy')).to_contain_text('$313.75 left')
        writes=p.evaluate('fixtureWrites')
        self.assertEqual(len(writes),1)
        doc=writes[0]['payload']
        self.assertEqual(doc['budget'],{month:{'Food':400}})
        self.assertEqual([(row['type'],row['category'],row['date'],row['amount']) for row in doc['tx']],
            [('Expense','Food',month+'-01',86.25)])
        p.click('#fp-next')
        p.click('#purchase-check summary')
        p.fill('#purchase-check input','25')
        expect(p.locator('#purchase-check output')).to_contain_text('$288.75 left')
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        p.evaluate("""()=>{const m=document.querySelector('#month').value;
          data.budget[m].Food=100;data.budget[m].Transport=10;render()}""")
        expect(p.locator('#purchase-check output')).to_contain_text('$11.25 over')
        p.select_option('#purchase-check select','Transport')
        expect(p.locator('#purchase-check output')).to_contain_text('$15.00 over')
        p.click('#purchase-check summary')
        expect(p.locator('#purchase-check input')).to_have_value('')
        p.click('#purchase-check summary')
        p.fill('#purchase-check input','23.20')
        p.evaluate("window.moneyRebootAuthClient.auth.signOut()")
        expect(p.locator('#purchase-check')).to_be_hidden()
        p.wait_for_function("!document.querySelector('#purchase-check input')?.value && !document.querySelector('#purchase-check b')?.textContent")

    def test_quick_back_and_save_failure(self):
        self.new_member()
        p=self.p
        p.goto(BASE+'/app.html')
        p.evaluate("window.fixtureFailCreate=true;verifyFixture('basic')")
        self.choose('quick')
        p.fill('#fp-limit','321.23')
        p.once('dialog',lambda dialog:dialog.dismiss())
        p.click('#fp-back')
        expect(p.locator('#fp-limit')).to_have_value('321.23')
        p.once('dialog',lambda dialog:dialog.accept())
        p.click('#fp-back')
        self.choose('quick')
        expect(p.locator('#fp-limit')).to_have_value('')
        p.fill('#fp-limit','50.00')
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('couldn’t confirm')
        expect(p.locator('#fp-limit')).to_be_disabled()
        expect(p.locator('#fp-next')).to_contain_text('Reload')
        self.assertFalse(p.evaluate('moneyRebootCloud.betaState().active'))
        self.assertEqual(p.evaluate('fixtureWrites.length'),1)
        p.evaluate("window.moneyRebootAuthClient.auth.signOut()")
        expect(p.locator('#first-plan')).to_have_count(0)

    def test_first_plan_walkthrough(self):
        p=self.p
        self.new_member()
        p.set_viewport_size({"width":375,"height":812})
        calls=[]
        p.on("request",lambda r:calls.append(r.url))
        p.goto(BASE+'/app.html')
        expect(p.locator('#first-plan')).to_have_count(0)
        p.evaluate("verifyFixture('trial')")
        guide=p.locator('#first-plan')
        expect(guide).to_be_visible()
        expect(p.locator('#fp-title')).to_contain_text('money goal')
        self.assertTrue(p.evaluate("document.querySelector('#first-plan').matches(':modal')"))
        self.choose('pay')
        p.fill('#fp-amount','0')
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('greater than')
        p.fill('#fp-amount','1,800.50')
        p.fill('#fp-date','2001-02-03')
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('date')
        month=p.locator('#month').input_value()
        p.fill('#fp-date',month+'-01')
        p.click('#fp-next')
        p.fill('#fp-amount','360.10')
        expect(p.locator('#fp-hint')).to_contain_text('20%')
        p.click('#fp-next')
        expect(guide).to_contain_text('Bank linking is off')
        p.fill('#fp-amount','38.75')
        expect(p.locator('#fp-hint')).to_contain_text('$321.35')
        p.select_option('#fp-category','Transport')
        expect(p.locator('#fp-hint')).not_to_contain_text('$321.35')
        p.click('#fp-next')
        expect(p.locator('#fp-total')).to_have_text('$1,761.75')
        p.locator('.fp-row').first.click()
        p.fill('#fp-amount','bad')
        p.click('#fp-back')
        expect(p.locator('#fp-total')).to_have_text('$1,761.75')
        p.locator('.fp-row').last.click()
        p.fill('#fp-amount','37.25')
        p.click('#fp-next')
        expect(p.locator('#fp-total')).to_have_text('$1,763.25')
        self.assertFalse(p.evaluate("!!window.fixtureWrites"))
        self.assertEqual(p.evaluate("data.tx.length"),0)
        self.assertNotIn('37.25',p.evaluate('JSON.stringify([localStorage,sessionStorage])'))
        p.click('#fp-next')
        expect(p.locator('#fp-title')).to_contain_text('Your plan is ready')
        writes=p.evaluate('window.fixtureWrites')
        self.assertEqual(len(writes),1)
        doc=writes[0]['payload']
        self.assertEqual(doc['budget'],{month:{'Food':360.10}})
        self.assertEqual([(x['type'],x['amount'],x['category']) for x in doc['tx']],
                         [('Income',1800.50,'Other'),('Expense',37.25,'Transport')])
        self.assertEqual(doc['tx'][0]['date'],month+'-01')
        self.assertFalse(any('plaid' in u or 'money-reboot-bank' in u for u in calls))
        p.click('#fp-next')
        expect(guide).to_have_count(0)
        expect(p.locator('#pocket-bar')).to_be_visible()
        expect(p.locator('#metrics')).to_contain_text('$1,763.25')
        self.assertFalse(p.evaluate("moneyRebootCloud.betaState().dirty"))
        p.evaluate("moneyRebootCloud.startGuided({tx:[],limits:{}})")
        self.assertEqual(p.evaluate('fixtureWrites.length'),1)

    def test_setup_skips_and_save_failure(self):
        self.new_member()
        p=self.p
        p.goto(BASE+'/app.html')
        p.evaluate("window.fixtureFailCreate=true;verifyFixture('basic')")
        self.choose('pay')
        p.click('#fp-later')
        p.click('#fp-later')
        p.select_option('#fp-category','Housing')
        p.fill('#fp-amount','35')
        p.click('#fp-next')
        expect(p.locator('#fp-total')).to_have_text('-$35.00')
        p.locator('.fp-row').last.click()
        p.click('#fp-later')
        expect(p.locator('#fp-total')).to_have_text('Empty plan')
        p.click('#fp-next')
        expect(p.locator('#fp-error')).to_contain_text('couldn’t confirm')
        self.assertEqual(p.evaluate('fixtureWrites[0].payload.tx'),[])
        self.assertFalse(p.evaluate('moneyRebootCloud.betaState().active'))
        expect(p.locator('#fp-next')).to_contain_text('Reload')
        p.evaluate("window.moneyRebootAuthClient.auth.signOut()")
        expect(p.locator('#first-plan')).to_have_count(0)
        expect(p.locator('#beta-access')).to_be_visible()

    def test_autosave_queue_and_recovery(self):
        p=self.p
        self.fixture()
        p.set_viewport_size({'width':390,'height':844})
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('founding')")
        self.returning_member()
        p.click('#beta-plan')
        expect(p.locator('#pocket-bar')).to_be_visible()
        p.evaluate("""()=>{
          window.addExpense=n=>{data.tx.push({type:'Expense',name:'Fictional',amount:n,category:'Food',date:document.querySelector('#month').value+'-01'});save()};
          window.holdUpdate=new Promise(r=>window.releaseUpdate=r);
          addExpense(18);addExpense(23);
        }""")
        p.wait_for_function("window.updates?.length===1")
        p.click('[data-tab=expense]')
        p.fill('#mr5-amount','12.34')
        p.evaluate("addExpense(28);releaseUpdate()")
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===3')
        self.assertEqual(p.evaluate("updates.map(u=>u.payload.tx.length)"),[2,3])
        self.assertTrue(p.evaluate("updates[0].payload.tx[0].manualId===updates[1].payload.tx[0].manualId"))
        expect(p.locator('#mr5-amount')).to_have_value('12.34')
        p.keyboard.press('Escape')
        expect(p.locator('#pocket-sync')).to_contain_text('Saved')
        p.context.set_offline(True)
        p.evaluate("addExpense(29)")
        expect(p.locator('#pocket-save')).to_contain_text('Offline')
        self.assertEqual(p.evaluate("updates.length"),2)
        p.context.set_offline(False)
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===4')
        p.evaluate("window.rejectUpdate=true;addExpense(30)")
        expect(p.locator('#pocket-save')).to_contain_text('Retry save')
        self.assertEqual(p.evaluate("data.tx.length"),5)
        p.evaluate("window.rejectUpdate=false")
        p.click('#pocket-save #beta-plan')
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===5')
        p.evaluate("window.conflict=true;addExpense(31)")
        expect(p.locator('#pocket-save')).to_contain_text('Plan changed elsewhere')
        p.evaluate("addExpense(32)")
        p.wait_for_timeout(750)
        self.assertEqual(p.evaluate("updates.length"),6)
        self.assertEqual(p.evaluate("data.tx.length"),7)
        p.click('#pocket-save #beta-plan')
        expect(p.locator('#mr-cloud-state')).to_contain_text('saved copy changed')

    def test_manual_preference_and_lock(self):
        self.fixture()
        p=self.p
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('basic')")
        self.returning_member()
        p.click('#beta-plan')
        expect(p.locator('#mr-cloud-manage')).to_be_enabled()
        p.click('#mr-cloud-manage')
        p.uncheck('#mr-auto-save')
        p.click('#mr-cloud-close')
        p.evaluate("data.budget[document.querySelector('#month').value]={Housing:400};save()")
        p.wait_for_timeout(850)
        self.assertFalse(p.evaluate('!!window.updates'))
        p.click('#beta-plan')
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===2')
        p.click('#mr-cloud-manage')
        p.check('#mr-auto-save')
        p.click('#mr-cloud-close')
        p.evaluate("data.budget={};save();verifyFixture('error')")
        expect(p.locator('#beta-access')).to_be_visible()
        p.wait_for_timeout(800)
        self.assertEqual(p.evaluate("window.updates.length"),1)

    def test_older_plan_asks_before_first_automatic_upload(self):
        p=self.p
        self.fixture()
        p.add_init_script("""window.planStore=id=>({
          eq(){return this},setHeader(){return this},select(){return this},update(o){this.updateRow=o;return this},
          async maybeSingle(){
            if(this.updateRow)window.legacySaved=this.updateRow;
            return {data:{user_id:id,revision:this.updateRow?2:1,created_at:'2026-12-15T10:00:00Z',
              payload:{tx:[],budget:{},goal:[],debt:[],sub:[],bills:[],paycheckPlans:[],assets:[],billPaid:{},review:{}}}};
          }
        });""")
        asks=[]
        def respond(dialog):
            asks.append(dialog.message)
            dialog.dismiss()
        p.on('dialog',respond)
        for owner in ['a','a','b']:
            p.goto(BASE+'/app.html')
            p.evaluate("id=>verifyFixture('basic',id)",owner)
            p.wait_for_function("window.moneyRebootCloud?.savedPlan() && !document.documentElement.hasAttribute('data-locked')")
            expect(p.locator('#first-plan')).to_have_count(0)
            self.assertFalse(p.evaluate('!!window.legacySaved'))
            p.evaluate("data.budget[document.querySelector('#month').value]={Food:410};save()")
            p.wait_for_timeout(700)
            self.assertFalse(p.evaluate('!!window.legacySaved'))
            p.click('#beta-plan')
            p.wait_for_function("window.legacySaved && moneyRebootCloud.savedPlan()?.revision===2")
        self.assertEqual(len(asks),2)
        self.assertIn('automatically',asks[0])

    def test_notification_settings(self):
        p=self.p
        self.fixture()
        def shot(name):
            if os.getenv('MONEY_REMINDER_SHOTS'):
                p.screenshot(path=os.environ['MONEY_REMINDER_SHOTS']+'/'+name+'.png')
        p.set_viewport_size({'width':390,'height':844})
        p.goto(BASE+'/app.html')
        p.evaluate("""()=>{
          const auth=window.moneyRebootAuthClient, rpc=auth.rpc.bind(auth);
          window.calls=[]; window.state={active:false,key:'B'+'A'.repeat(86)};
          auth.rpc=async(name,args)=>{
            if(name!=='mr_device_reminder')return rpc(name,args);
            calls.push(args.op);
            if(args.op.startsWith('save'))Object.assign(state,{active:true,hour:args.hr,day:args.dow,zone:args.tz,billLead:({save_one:1,save_three:3,save_due:0})[args.op]??null});
            if(args.op==='off')state.active=false;
            return {data:state};
          };
          window.PushManager=class {};
          Object.defineProperty(window,'Notification',{configurable:true,value:{permission:'default'}});
          window.reg={active:true,pushManager:{
            getSubscription:async()=>window.__fakePush,
            async subscribe(opts){
              if(!opts.userVisibleOnly||opts.applicationServerKey?.length!==65)throw Error('bad subscription');
              calls.push('subscribe');return window.__fakePush={endpoint:'https://web.push.apple.com/example',async unsubscribe(){calls.push('unsubscribe');window.__fakePush=null;return true}}
            }
          }};
          Object.defineProperty(navigator,'serviceWorker',{value:{register:async()=>window.reg}});
          verifyFixture('trial');
        }""")
        expect(p.locator('.reminder-entry')).to_have_count(1)
        self.returning_member()
        p.click('#beta-plan')
        p.locator('#pocket-bar [data-tab=more]').click()
        entry=p.locator('.reminder-entry')
        expect(entry).to_be_visible()
        self.assertEqual(p.evaluate('calls'),[])
        shot('menu')
        entry.click()
        form=p.locator('#mr-reminders')
        start=form.locator('.rem-on')
        expect(start).to_be_visible()
        self.assertEqual(p.evaluate('calls'),['status'])
        shot('settings')
        bills=form.locator('[name=bills]')
        expect(bills).to_have_value('1')
        expect(form.locator('[name=repeat]')).to_have_value('-2')
        bills.select_option('-1')
        start.click()
        self.assertEqual(p.evaluate('calls'),['status'])
        bills.select_option('3')
        start.click()
        expect(form.locator('.rem-state')).to_contain_text('3 days before')
        self.assertEqual(p.evaluate('[state.billLead,state.day,state.hour]'),[3,-2,9])
        form.locator('.rem-heading button').click()
        entry.click()
        expect(form.locator('[name=bills]')).to_have_value('3')
        bills.select_option('-1')
        form.locator('[name=repeat]').select_option('-1')
        form.locator('[name=time]').select_option('17')
        start.click()
        expect(start).to_have_text('Save changes')
        self.assertEqual(p.evaluate('[state.day,state.hour]'),[-1,17])
        shot('enabled')
        form.locator('[name=repeat]').select_option('1')
        start.click()
        self.assertEqual(p.evaluate('state.day'),1)
        form.locator('.rem-sample').click()
        form.locator('.rem-off').click()
        expect(form.locator('.rem-state')).to_contain_text('off for this device')
        self.assertEqual(p.evaluate('calls'),['status','subscribe','save_three','status','save','save','test','off','unsubscribe'])
        form.locator('.rem-heading button').click()
        p.evaluate("Notification.permission='denied'")
        entry.click()
        expect(form.locator('.rem-state')).to_contain_text('blocked')
        expect(start).to_be_hidden()
        form.locator('.rem-heading button').click()
        p.evaluate("Object.defineProperty(navigator,'userAgent',{value:'iPhone Safari'})")
        p.set_viewport_size({'width':320,'height':640})
        entry.click()
        expect(start).to_have_text('Add to Home Screen')
        self.assertTrue(form.evaluate("e=>e.scrollWidth<=e.clientWidth"))
        shot('ios-setup')
        start.click()
        expect(p.locator('#pocket-setup')).to_be_visible()

    def test_pocket_plan(self):
        p=self.p
        self.fixture()
        p.set_viewport_size({'width':320,'height':640})
        p.goto(BASE+'/app.html')
        bar=p.locator('#pocket-bar')
        expect(bar).to_be_hidden()
        p.evaluate("verifyFixture('basic')")
        self.returning_member()
        expect(p.locator('#beta-plan')).to_be_enabled()
        expect(bar).to_be_hidden()
        p.click('#beta-plan')
        expect(bar).to_be_visible()
        expect(p.locator('#metrics .card').nth(2)).to_be_in_viewport()
        expect(bar.locator('[aria-current=page]')).to_have_text('Home')
        p.click('#clarity-action-button')
        expect(p.locator('#tx [name=type]')).to_have_value('Income')
        p.fill('#tx [name=name]','Example paycheck')
        p.fill('#tx [name=amount]','400')
        p.click('#tx button')
        expect(p.locator('#tx')).to_be_hidden()
        expect(p.locator('#pocket-sync')).to_contain_text('Sav')
        expect(p.locator('#pocket-sync')).to_be_in_viewport()
        p.click('[data-tab=expense]')
        p.fill('#mr5-amount','16.50')
        p.get_by_role('button',name='Add to plan',exact=True).click()
        p.click('[data-tab=activity]')
        expect(bar.locator('[aria-current=page]')).to_have_text('Activity')
        expect(p.locator('#transactions')).to_contain_text('$16.50')
        p.fill('#mr-tx-search','Example')
        expect(p.locator('#transactions tr:visible')).to_have_count(1)
        p.fill('#mr-tx-search','')
        p.locator('.mr-edit-tx').first.click()
        p.fill('#mr-edit-amount','500')
        p.click('#mr-edit-form button[type=submit]')
        p.click('[data-tab=budgets]')
        expect(p.locator('#budget')).to_be_visible()
        p.click('[data-tab=more]')
        expect(p.locator('#mr-account-privacy-open')).to_be_visible()
        expect(p.locator('.coach-launch')).to_have_count(0)
        p.click('main .pocket-pin')
        expect(p.locator('#pocket-setup')).to_be_visible()
        p.click('#pocket-close')
        p.click('#nav .mr5-review-tab')
        expect(p.locator('#mr5-review')).to_be_visible()
        p.click('[data-tab=home]')
        expect(p.locator('#metrics')).to_contain_text('$483.50')
        self.assertTrue(p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
        p.click('[data-tab=more]')
        p.set_viewport_size({'width':1366,'height':800})
        expect(bar).to_be_hidden()
        expect(p.locator('header #nav')).to_be_visible()
        p.wait_for_function("moneyRebootCloud.savedPlan()?.revision>=2")
        expect(p.locator('#beta-home #beta-plan')).to_be_hidden()
        self.assertEqual(p.evaluate("updates.at(-1).payload.tx.length"),2)
        p.set_viewport_size({'width':390,'height':844})
        expect(bar).to_be_visible()
        expect(p.locator('#pocket-save')).to_be_hidden()
        p.evaluate("verifyFixture('error')")
        expect(p.locator('#beta-access')).to_be_visible()
        expect(bar).to_be_hidden()
        expect(p.locator('main')).to_be_hidden()

    def test_member_checkout(self):
        # Supply the exact built site at its production origin. Block all egress.
        from pathlib import Path
        from urllib.parse import urlsplit
        dist=(Path.cwd()/"dist").resolve()
        p=self.p
        p.set_viewport_size({"width":375,"height":820})
        self.fixture()
        calls=[]
        state={"state":"new","manage":False,"plans":["basic","plus"]}
        dest="https://checkout.stripe.com.attacker.invalid/c/pay/cs_live_bad"
        def route(req):
            url=urlsplit(req.request.url)
            if url.path=="/functions/v1/money-reboot-live-billing":
                headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,content-type","Access-Control-Allow-Methods":"POST"}
                if req.request.method=="OPTIONS":
                    req.fulfill(status=204,headers=headers)
                    return
                payload=req.request.post_data_json
                calls.append(payload)
                if payload["action"]=="stopFounding":
                    req.fulfill(json={"endsAt":1900000000},headers=headers)
                    return
                req.fulfill(json=state if payload["action"]=="status" else {"url":dest},headers=headers)
            elif url.hostname in ("checkout.stripe.com","billing.stripe.com"):
                req.fulfill(status=200,content_type="text/plain",body="Fictional Checkout")
            elif url.path.endswith('supabase-2.117.1.js'):
                req.fallback()
            elif url.hostname=="mymoneyreboot.com":
                file=(dist/url.path.lstrip("/")).resolve()
                if file.is_relative_to(dist) and file.is_file():
                    req.fulfill(path=file)
                else:
                    req.abort()
            else:
                req.abort()
        p.route('**/*',route)
        p.goto('https://mymoneyreboot.com/app.html?billing=success')
        p.evaluate("verifyFixture(null)")
        expect(p.locator('#metrics')).to_have_count(0)
        expect(p.locator('#member-billing')).to_contain_text('Basic · $6.99/month')
        expect(p.locator('#member-billing')).to_contain_text('Plus · $11.99/month')
        p.locator('#member-billing button').first.click()
        expect(p.locator('#beta-access p')).to_contain_text('couldn’t open Stripe')
        self.assertEqual(calls[-1],{"action":"checkout","plan":"basic","cents":699,"interval":"month","currency":"usd"})
        self.assertTrue(p.url.startswith('https://mymoneyreboot.com/app.html'))
        for path in ("g/pay/cs_test_fake","other/pay/cs_live_fake"):
            dest="https://checkout.stripe.com/"+path
            p.locator('#member-billing button').last.click()
            expect(p.locator('#member-billing button').last).to_be_enabled()
            self.assertTrue(p.url.startswith("https://mymoneyreboot.com/app.html"))
        for path in ("c/pay/cs_live_fake","g/pay/cs_live_fake"):
            dest="https://checkout.stripe.com/"+path
            p.locator('#member-billing button').last.click()
            expect(p).to_have_url(dest)
            self.assertEqual(calls[-1]["cents"],1199)
            p.goto("https://mymoneyreboot.com/app.html")
            p.evaluate("verifyFixture(null)")
            expect(p.locator('#member-billing button').first).to_be_visible()
        state.update(plans=['founding','basic'])
        p.evaluate("verifyFixture(null)")
        expect(p.locator('#member-billing button').first).to_have_text('Plus + Family · $2.99/month')
        expect(p.locator('#beta-access p')).to_contain_text('12 payments')
        p.locator('#member-billing button').first.click()
        expect(p).to_have_url(dest)
        self.assertEqual(calls[-1],{"action":"checkout","plan":"founding","cents":299,"interval":"month","currency":"usd"})
        p.goto("https://mymoneyreboot.com/app.html")
        state.update(plans=['basic'])
        p.evaluate("verifyFixture(null)")
        expect(p.locator('#beta-access h1')).to_have_text('Basic membership')
        expect(p.locator('#member-billing button')).to_have_count(1)
        expect(p.locator('#member-billing button')).to_have_text('Basic · $6.99/month')
        expect(p.locator('#member-billing a')).to_have_count(0)
        expect(p.locator('.member-policies a[href="terms.html"]')).to_be_visible()
        expect(p.locator('.member-policies a[href="privacy.html"]')).to_be_visible()
        expect(p.locator('#beta-access p')).to_contain_text('Renews monthly')
        self.assertTrue(p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        state.update(state="manage",manage=True)
        p.evaluate("verifyFixture(null)")
        expect(p.locator('#member-manage')).to_be_visible()
        expect(p.locator('#member-billing')).not_to_contain_text('Basic')
        p.evaluate("verifyFixture('basic')")
        self.returning_member()
        expect(p.locator('#mr-top-account-actions #member-manage')).to_be_visible()
        expect(p.locator('#beta-plan')).to_be_enabled()
        p.click('#beta-plan')
        expect(p.locator('#metrics')).to_be_visible()
        p.click('[data-tab=more]')
        expect(p.locator('#mr-top-account-actions #member-manage')).to_be_visible()
        self.assertTrue(p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        dest="https://billing.stripe.com/p/session?secret="
        p.locator('#member-manage').click()
        expect(p.locator('#member-manage')).to_contain_text('Retry')
        dest="https://billing.stripe.com/p/session?secret=synthetic"
        p.locator('#member-manage').click()
        expect(p).to_have_url(dest)
        self.assertEqual(calls[-1],{"action":"portal"})

        state.update(founding=True)
        p.goto('https://mymoneyreboot.com/app.html')
        p.evaluate("verifyFixture('founding')")
        self.returning_member()
        p.once("dialog",lambda dialog: dialog.accept())
        p.locator('#member-stop').click()
        expect(p.locator('#member-stop')).to_contain_text('No renewal')
        self.assertEqual(calls[-1],{"action":"stopFounding","confirm":True})

    def test_paid_access(self):
        p=self.p
        self.fixture()
        p.goto(BASE+'/app.html')
        for tier in [None,'beta','error','basic','plus']:
            if tier=='plus':
                # A tier change clears every previously mounted tool. The fake SDK
                # loses its in-memory session on reload. Re-authenticate explicitly.
                with p.expect_navigation():
                    p.evaluate("verifyFixture('plus')")
                expect(p.locator('#beta-access h1')).to_have_text('Member sign in')
                expect(p.locator('#metrics')).to_have_count(0)
            p.evaluate('tier=>verifyFixture(tier)',tier)
            if tier in ('basic','plus'):
                expect(p.locator('#metrics')).to_be_visible()
                expect(p.locator('#trial-info')).to_have_count(1 if tier=='plus' else 0)
                expect(p.locator('#family-trial')).to_have_count(0)
            else:
                expect(p.locator('#beta-access h1')).to_have_text('Subscription required' if tier is None else 'Access check unavailable')
                self.assertFalse(p.evaluate('!!window.moneyRebootApp'))
                expect(p.locator('#budget')).to_have_count(0)
        p.evaluate('verifyFixture(null)')
        expect(p.locator('#beta-access')).to_be_visible()
        expect(p.locator('#metrics')).to_have_count(0)

    def test_manual_plan_isolated_from_beta_and_device(self):
        p=self.p
        self.fixture()
        accounts={}
        def read(owner):
            return accounts.get(owner)
        def write(owner,row):
            accounts[owner]=row
            return row
        p.expose_function("readPlan",read)
        p.expose_function("writePlan",write)
        p.add_init_script("""
          window.planStore=id=>({
            filters:{},select(){return this},setHeader(){return this},
            eq(k,v){this.filters[k]=v;return this},
            insert(row){this.row=row;return this},
            update(row){this.patch=row;return this},
            async single(){
              if(this.row.user_id!==id||await readPlan(id))throw Error('Insert refused');
              return {data:await writePlan(id,{...this.row,revision:1,created_at:'2026-12-01T00:00:00Z'})}
            },
            async maybeSingle(){
              const stored=await readPlan(id);
              if(this.filters.user_id!==id)throw Error('Owner mismatch');
              if(!this.patch)return {data:stored};
              if(!stored||stored.revision!==this.filters.revision||stored.created_at!==this.filters.created_at)
                return {error:true};
              return {data:await writePlan(id,{...stored,...this.patch,revision:stored.revision+1})}
            }
          });
        """)
        requests=[]
        p.on("request",lambda r:requests.append(r.url))
        p.goto(BASE+'/app.html')
        p.evaluate("localStorage.setItem('mr-customer-demo-v1',JSON.stringify({tx:[{name:'Private demo marker'}]}))")
        def login(owner):
            p.goto(BASE+'/app.html?preview=budget')
            p.evaluate("owner=>verifyFixture('basic',owner)",owner)
            if owner not in accounts: self.returning_member()
            expect(p.locator('#beta-home')).to_be_visible()
            expect(p.locator('#beta-review,.mr-plus-offer:visible,#start-guide')).to_have_count(0)
            expect(p.locator('#ess-example-bills')).to_be_hidden()
        login("alice")
        expect(p.locator("#beta-plan")).to_be_enabled()
        self.assertEqual(accounts,{})
        self.assertEqual(p.evaluate("data.tx.length"),0)
        p.click("#beta-plan")
        expect(p.locator("#clarity-action-button")).to_have_text("Add income")
        p.click("#clarity-action-button")
        expect(p.locator('#tx [name=type]')).to_have_value("Income")
        month=p.locator('#month').input_value()
        p.fill('#tx [name=date]',month+'-01')
        p.fill('#tx [name=name]','Fictional Payroll')
        p.fill('#tx [name=amount]','4000')
        p.click('#tx button')
        p.locator('.mr-edit-tx').first.click()
        p.fill('#mr-edit-amount','4100')
        # Let the preceding write finish with the editor still open.
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===2')
        expect(p.locator('#mr-edit-amount')).to_have_value('4100')
        p.click('#mr-edit-form button[type=submit]')
        p.click('#nav button[onclick*="budgets"]')
        p.select_option('#budget [name=category]','Housing')
        p.fill('#budget [name=amount]','1230')
        p.click('#budget button')
        expect(p.locator('#budget-allocation')).to_contain_text("30%")
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision>=2')
        expect(p.locator('#beta-plan')).to_be_hidden()
        self.assertEqual(accounts['alice']['payload']['tx'][0]['amount'],4100)
        self.assertNotIn('sampleChecking',accounts['alice']['payload'])
        self.assertNotIn('Fictional Payroll',p.evaluate('JSON.stringify(localStorage)'))
        self.assertIn('Private demo marker',p.evaluate("localStorage.getItem('mr-customer-demo-v1')"))
        login("alice")
        expect(p.locator('#metrics')).to_contain_text('$4,100')
        expect(p.locator('#first-plan')).to_have_count(0)
        self.assertEqual(p.evaluate("data.budget[document.querySelector('#month').value].Housing"),1230)
        p.set_viewport_size({"width":375,"height":820})
        login("bob")
        expect(p.locator("#beta-plan")).to_be_enabled()
        p.click('#beta-plan')
        expect(p.locator('#beta-plan')).to_be_hidden()
        self.assertEqual(p.evaluate("data.tx.length"),0)
        self.assertEqual(p.evaluate("data.budget"),{})
        p.click('[data-tab=expense]')
        p.fill('#mr5-amount','7.25')
        p.get_by_role('button',name='Add to plan',exact=True).click()
        p.wait_for_function('moneyRebootCloud.savedPlan()?.revision===2')
        expect(p.locator('#pocket-save')).to_be_hidden()
        expect(p.locator('#pocket-sync')).to_contain_text('Saved')
        expect(p.locator('#mr5-toast.shown')).to_have_count(0)
        self.assertEqual(accounts['bob']['payload']['tx'][0]['amount'],7.25)
        self.assertEqual(len(accounts['alice']['payload']['tx']),1)
        p.goto(BASE+'/app.html')
        p.evaluate("verifyFixture('basic','bob')")
        expect(p.locator('#metrics')).to_contain_text('$7.25')
        expect(p.locator('#first-plan')).to_have_count(0)
        expect(p.locator('#pocket-bar')).to_be_visible()
        self.assertTrue(p.evaluate('document.documentElement.scrollWidth<=innerWidth+1'))
        self.assertFalse(any('plaid' in u or 'money-reboot-bank' in u for u in requests))

    def test_privacy_after_access_ends(self):
        p=self.p
        p.set_viewport_size({"width":375,"height":820})
        self.fixture()
        p.goto(BASE+'/app.html')
        p.evaluate('verifyFixture(null)')
        gate=p.locator('#beta-access')
        expect(gate.locator('h1')).to_have_text('Subscription required')
        gate.get_by_role('button',name='Data & privacy').click()
        expect(p.locator('#mr-privacy-request')).to_be_visible()
        expect(p.locator('#mr-privacy-plan-tools')).to_be_hidden()
        expect(p.locator('#metrics')).to_have_count(0)
        p.keyboard.press("Escape")
        p.evaluate("window.moneyRebootAuthClient.auth.signOut()")
        expect(gate.locator('h1')).to_have_text('Member sign in')
        expect(gate.get_by_role('button',name='Data & privacy')).to_be_hidden()

    def test_expiry_and_integrity(self):
        p=self.p
        self.fixture()
        p.goto(BASE+'/app.html')
        p.evaluate("window.fixtureSource+=' ';verifyFixture('plus')")
        expect(p.locator('#beta-access h1')).to_have_text('Access check unavailable')
        self.assertFalse(p.evaluate('!!window.moneyRebootApp'))
        p.evaluate("window.fixtureSource=window.fixtureSource.slice(0,-1);window.fixtureTtl=3;verifyFixture('plus')")
        expect(p.locator('#metrics')).to_be_visible()
        expect(p.locator('#metrics')).to_be_hidden()
        expect(p.locator('#beta-access')).to_be_visible()
        expect(p.locator('#first-plan')).to_have_count(0)

    def test_income_shares(self):
        p=self.p
        p.set_viewport_size({'width':375,'height':820})
        p.goto(BASE+'/#budget')
        expect(p.locator('.income-shares')).to_contain_text('53.5%')
        expect(p.locator('.income-shares li').first).to_contain_text('28.8%')
        expect(p.locator('.income-shares li').last).to_contain_text('$2,420')
        self.fixture()
        p.goto(BASE+'/beta.html')
        p.evaluate("verifyFixture()")
        expect(p.locator('#metrics')).to_be_visible()
        p.evaluate('''() => {
          const m=document.getElementById('month').value;
          window.monthUnderTest=m;
          data.tx=[]; data.budget={[m]:{Housing:1200,Food:400}};render();
          document.querySelector('#mr-budget').click();
        }''')
        box=p.locator('#budget-allocation')
        expect(box).to_be_visible()
        expect(box).to_contain_text('Record income')
        p.evaluate('''() => {
          data.tx=[{amount:4000,type:'Income',date:monthUnderTest+'-01',category:'Other',name:'Job'},
            {amount:1000,type:'Income',date:'2001-05-02',category:'Other',name:'Old'}];
          render()
        }''')
        expect(box.locator('li').first).to_contain_text('30%')
        expect(box.locator('li').last).to_contain_text('60%')
        p.locator('#budget input').fill('800')
        expect(p.locator('#budget-share-preview')).to_contain_text('20%')
        p.evaluate('data.budget[monthUnderTest].Food=3200;render()')
        expect(box).to_contain_text('110%')
        expect(box.locator('li').last).to_contain_text('Over income')
        expect(box.locator('li').last).to_contain_text('$400')
        self.assertTrue(box.evaluate('e=>e.scrollWidth<=e.clientWidth+1'))

    def test_session_verification(self):
        p=self.p
        self.fixture()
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
