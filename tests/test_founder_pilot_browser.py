"""Test the staged phone panel with no network or signed-in user."""
import os
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

FILES = Path(__file__).resolve().parents[1]
PANEL = FILES / 'beta-assets/bank'


class FounderPreview(unittest.TestCase):
    def setUp(self):
        runtime = sync_playwright().start()
        self.addCleanup(runtime.stop)
        if os.environ.get('PILOT_TEST_WEBKIT'):
            browser = runtime.webkit.launch()
        else:
            browser = runtime.chromium.launch(
                executable_path=os.environ.get('CHROMIUM_PATH') or None)
        self.addCleanup(browser.close)
        self.page = browser.new_page(viewport={'width': 320, 'height': 640},
                                     has_touch=True, is_mobile=True)
        self.errors = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.route('**/*', lambda route: self.fail('Unexpected network request'))
        self.page.set_content("""
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <dialog id="plus-sheet" style="box-sizing:border-box"><div id="root"></div></dialog>
          <script>document.querySelector("dialog").showModal()</script>""")
        self.page.add_style_tag(path=str(FILES / 'beta-assets/customer.css'))
        self.page.add_style_tag(path=str(PANEL / 'panel.css'))
        self.page.add_script_tag(content=(PANEL / 'panel.mjs').read_text().replace(
            'export function mountBankPilot', 'window.mountBankPilot=function'))
        self.page.evaluate("""() => {
          window.calls=[];
          window.abortPilot=new AbortController();
          const intent="00000000-0000-4000-9000-000000000003";
          window.reply={state:'ready',version:'v1'};
          mountBankPilot(document.querySelector('#root'), {
            version:'v1',signal:abortPilot.signal,
            async request(body) {
              calls.push(body);
              if(window.late)await new Promise(r=>window.resume=r);
              return {intent,...reply};
            }
          });
        }""")

    def check_width(self):
        self.assertTrue(self.page.locator('dialog').evaluate(
            'el=>el.scrollWidth<=el.clientWidth && el.offsetWidth<=innerWidth'))
        self.assertFalse(self.errors)

    def button(self, name):
        return self.page.get_by_role('button', name=name, exact=True)

    def respond(self, value):
        self.page.evaluate('v=>{window.reply=v}', value)

    def test_consent_link_review_and_disconnect(self):
        p = self.page
        self.check_width()
        start = self.button('Set up with Plaid')
        expect(start).to_be_disabled()
        self.assertEqual(p.evaluate('calls'), [{'action': 'status'}])
        p.get_by_role('checkbox').check()
        self.respond({'state': 'link', 'url': 'https://secure.plaid.com/hl/demoHostedLink01'})
        start.tap()
        self.assertEqual(p.evaluate('calls[1]'),
                         {'action': 'start', 'consent': True, 'version': 'v1'})
        link = p.get_by_role('link')
        expect(link).to_have_attribute('rel', 'noopener noreferrer')
        expect(link).to_have_attribute('target', '_blank')
        self.respond({'state': 'pending'})
        self.button('I finished in Plaid').tap()
        expect(link).to_have_count(0)
        self.respond({'state': 'connected'})
        self.button('I finished in Plaid').tap()
        self.respond({'state': 'review', 'rows': [
            {'date': '2026-12-10', 'type': 'Expense', 'cents': 2671,
             'label': '<img onerror=boom>' + ('w' * 85), 'category': 'Food'}
        ]})
        self.button('View transactions').tap()
        expect(p.locator('li')).to_contain_text('−$26.71')
        expect(p.locator('img')).to_have_count(0)
        self.check_width()
        self.button('Disconnect bank').tap()
        expect(p.locator('li')).to_have_count(0)
        self.assertEqual(p.evaluate('calls.at(-1).action'), 'review')
        self.respond({'state': 'disconnected'})
        self.button('Yes, disconnect').tap()
        expect(p.locator('h3')).to_have_text('No bank connected')
        self.assertEqual(p.evaluate('calls.at(-1).action'), 'disconnect')
        self.check_width()

    def test_wrong_domain_disabled_pilot_and_late_response(self):
        p = self.page
        p.get_by_role('checkbox').check()
        self.respond({'state': 'link', 'url': 'https://secure.plaid.com.example.org/hl/invalid01'})
        self.button('Set up with Plaid').tap()
        expect(p.get_by_role('link')).to_have_count(0)
        self.respond({'state': 'connected', 'paused': True})
        self.button('Check status').tap()
        expect(self.button('View transactions')).to_have_count(0)
        expect(self.button('Disconnect bank')).to_be_visible()
        self.respond({'state': 'connected'})
        self.button('Check status').tap()
        p.evaluate('window.late=true')
        self.button('View transactions').tap()
        p.evaluate('abortPilot.abort();window.resume()')
        expect(p.locator('#root')).to_be_empty()
        self.assertFalse(self.errors)

    def test_expiry_explains_why_setup_cannot_continue(self):
        self.page.get_by_role('checkbox').check()
        self.respond({'state':'link','paused':True,'until':'2020-01-01T00:00:00Z'})
        self.button('Set up with Plaid').tap()
        expect(self.page.locator('h3')).to_have_text('Setup time expired')
        expect(self.button('I finished in Plaid')).to_have_count(0)
        self.respond({'state':'complete'})
        self.button('Check status').tap()
        expect(self.page.locator('h3')).to_have_text('Bank test closed')
        expect(self.page.get_by_role('button')).to_have_count(0)
        self.assertEqual(self.page.evaluate('calls.map(x=>x.action)'), ['status','start','status'])
        self.check_width()

    def visibility(self, hidden):
        self.page.evaluate("""h=>{
          Object.defineProperty(document,'hidden',{configurable:true,value:h});
          document.dispatchEvent(new Event('visibilitychange'));
        }""", hidden)

    def test_handoff_needs_open_then_return_and_checks_just_once(self):
        p = self.page
        p.get_by_role('checkbox').check()
        self.respond({'state': 'link', 'url': 'https://secure.plaid.com/hl/demoHostedLink01'})
        self.button('Set up with Plaid').tap()
        self.visibility(True)
        self.visibility(False)
        self.assertEqual(p.evaluate('calls.length'), 2)
        p.get_by_role('link').evaluate("""a=>{
          a.addEventListener('click', e=>e.preventDefault(),{once:true});a.click();
        }""")
        self.respond({'state': 'pending'})
        self.visibility(True)
        self.assertEqual(p.evaluate('calls.length'), 2)
        self.visibility(False)
        expect(p.locator('h3')).to_have_text('Still waiting for Plaid')
        self.visibility(True)
        self.visibility(False)
        self.assertEqual(p.evaluate('calls.map(x=>x.action)'), ['status','start','finish'])
        self.respond({'state': 'connected'})
        self.button('I finished in Plaid').tap()
        expect(p.locator('h3')).to_have_text('Bank connected')
        self.check_width()

    def test_totals_filter_and_background_privacy(self):
        p = self.page
        p.get_by_role('checkbox').check()
        self.respond({'state':'connected'})
        self.button('Set up with Plaid').tap()
        def row(kind, cents, category, label):
            return {'type':kind,'cents':cents,'category':category,'label':label,'date':'2026-12-21'}
        self.respond({'state':'review', 'rows':[row('Income',90000,'Other','Payroll'),
                     row('Expense',1027,'Food','Test café'),row('Expense',2973,'Food','Grocer'),
                     row('Expense',1000,'Other','Other shop')]})
        self.button('View transactions').tap()
        expect(p.locator('.bp-stats strong')).to_have_text('$50.00')
        expect(p.locator('.bp-stats')).to_contain_text('80%')
        p.locator('.bp-bar').filter(has_text='Food').tap()
        expect(p.locator('li:visible')).to_have_count(2)
        expect(p.locator('.bp-count')).to_have_text('Food · 2 entries')
        self.button('Show all').tap()
        expect(p.locator('li:visible')).to_have_count(4)
        self.check_width()
        self.visibility(True)
        expect(p.locator('#root')).not_to_contain_text('Grocer')
        expect(p.locator('.bp-review')).to_have_count(0)
        self.visibility(False)
        expect(p.locator('h3')).to_have_text('Preview hidden')
        self.respond({'state':'connected'})
        self.button('Check status').tap()
        self.respond({'state':'review', 'rows':[row('Expense',1000,'Other','Other shop')]})
        p.evaluate('window.late=true')
        self.button('View transactions').tap()
        self.visibility(True)
        self.visibility(False)
        p.evaluate('resume()')
        expect(p.locator('h3')).to_have_text('Preview hidden')
        expect(p.locator('#root')).not_to_contain_text('Other shop')

    def test_invalid_or_wrong_review_is_never_displayed(self):
        p = self.page
        p.get_by_role('checkbox').check()
        self.respond({'state':'connected'})
        self.button('Set up with Plaid').tap()
        row={'date':'2026-12-14','type':'Expense','category':'Food','label':'Grocer','cents':4}
        for patch in [{'intent':'00000000-0000-4000-9000-000000000007'},
                      {'rows':[{**row,'date':'2026-02-31'}]}, {'rows':[row]*51},
                      {'rows':[{**row,'cents':-600}]}]:
            self.respond({'state':'review','rows':[row],**patch})
            self.button('View transactions').tap()
            expect(p.locator('h3')).to_have_text('Bank access unavailable')
            expect(p.locator('#root')).not_to_contain_text('Grocer')
            self.respond({'state':'connected'})
            self.button('Check status').tap()
        self.respond({'state':'review','rows':[]})
        self.button('View transactions').tap()
        expect(p.locator('#root')).to_contain_text('No eligible transactions')
        expect(p.locator('.bp-stats')).to_have_count(0)
        self.check_width()
