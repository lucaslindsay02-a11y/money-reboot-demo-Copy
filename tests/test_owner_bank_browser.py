"""Use the real local member SDK and built site with simulated API responses."""
import base64
import json
import mimetypes
import os
import time
import unittest
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

DIST = Path(__file__).resolve().parents[1] / "dist"
ORIGIN = 'https://mymoneyreboot.com'
HOST = 'abgkkvkcslezrmbqxbht.supabase.co'


def encoded(obj):
    return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip('=')


class BankPage(unittest.TestCase):
    def test_signed_in_mobile_flow(self):
        runtime = sync_playwright().start()
        self.addCleanup(runtime.stop)
        webkit = bool(os.environ.get('PILOT_TEST_WEBKIT'))
        browser = runtime.webkit.launch() if webkit else runtime.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH') or None)
        self.addCleanup(browser.close)
        page = browser.new_page(viewport={'width': 390 if webkit else 320, 'height': 780},
                                has_touch=True, is_mobile=True, service_workers='block')
        page.set_default_timeout(7500)
        errors, calls = [], []
        user = {'id': '00000000-0000-4000-8000-000000000012', 'role': 'authenticated',
                'email': 'operator@example.invalid', 'email_confirmed_at': '2026-12-01T00:00:00Z',
                'is_anonymous': False, 'user_metadata': {}, 'app_metadata': {}}
        claims = {'sub': user['id'], 'session_id': '30000000-0000-4000-8000-000000000013',
                  'role': user['role'], 'exp': int(time.time()) + 3600}
        jwt = encoded({'alg': 'HS256', 'typ': 'JWT'})+'.'+encoded(claims)+'.ZmFrZQ'
        intent = '11111111-0000-4000-8000-000000000012'
        status = 'ready'

        def dispatch(route):
            nonlocal status
            r = route.request
            url = urlparse(r.url)
            if r.url.startswith(ORIGIN+'/') and r.method == 'GET':
                if os.environ.get('MONEY_BANK_CHECK_HOSTED') == '1':
                    return route.continue_()
                path = (DIST / url.path.lstrip('/')).resolve()
                if DIST in path.parents and path.is_file():
                    return route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'text/plain')
                return route.abort()
            if url.hostname != HOST:
                errors.append('unexpected host')
                return route.abort()
            headers = {'Access-Control-Allow-Origin': ORIGIN,
                       'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST'}
            if url.path == '/auth/v1/token':
                result = {'user': user, 'access_token': jwt, 'token_type': 'bearer',
                          'expires_in': 3600, 'refresh_token': 'test-only-credential'}
            elif url.path == '/auth/v1/user':
                result = user
            elif url.path == '/functions/v1/money-reboot-owner-bank':
                self.assertEqual(r.headers.get('authorization'), 'Bearer '+jwt)
                body = r.post_data_json
                calls.append(body['action'])
                if body['action'] == 'status':
                    result = {'state': status, 'version': 'owner-us-1'}
                    if status != 'ready':
                        result['intent'] = intent
                elif body['action'] == 'start':
                    self.assertEqual(body, {'action':'start','consent':True,'version':'owner-us-1'})
                    status = 'link'
                    result = {'state': status,'intent':intent,'url':'https://secure.plaid.com/hl/exampleOnly'}
                else:
                    self.assertEqual(body.get('intent'),intent)
                    if body['action']=='finish':
                        status = 'connected'
                        result = {'state':status}
                    elif body['action']=='review':
                        result = {'state':'review','rows':[{'type':'Expense','label':'Fictional market',
                                   'date':'2026-12-12','category':'Food','cents':2671}]}
                    else:
                        self.assertEqual(body['action'],'disconnect')
                        status = 'disconnected'
                        result = {'state':status}
            else:
                result = None
            route.fulfill(content_type='application/json',body=json.dumps(result),headers=headers)

        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*', dispatch)
        page.goto(ORIGIN+'/bank.html')
        page.locator('#login').tap()
        page.locator('#mr-account-input-email').fill(user['email'])
        page.locator('#mr-account-input-password').fill('Fictional-password1')
        page.locator('#mr-account-submit').tap()
        expect(page).to_have_url(ORIGIN+'/bank.html',timeout=12000)
        check = page.get_by_role('checkbox')
        expect(check).to_be_visible()
        self.assertEqual(calls,['status'])
        self.assertTrue(page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        if os.environ.get('MONEY_BANK_SCREEN'):
            page.screenshot(path=os.environ['MONEY_BANK_SCREEN'],full_page=True)
        check.check()
        page.get_by_text('Set up with Plaid',exact=True).tap()
        expect(page.locator('a[href*="secure.plaid.com"]')).to_have_count(1)
        page.reload()
        page.get_by_text('I finished in Plaid',exact=True).tap()
        page.get_by_text('View transactions',exact=True).tap()
        expect(page.locator('#bank-content')).to_contain_text('Fictional market')
        self.assertFalse(page.evaluate("""['Fictional market','exampleOnly'].some(s=>
          JSON.stringify([localStorage,sessionStorage]).includes(s))"""))
        page.get_by_text('Disconnect bank',exact=True).tap()
        page.get_by_text('Yes, disconnect',exact=True).tap()
        expect(page.locator('h3')).to_have_text('No bank connected')
        self.assertEqual(calls,['status','start','status','finish','review','disconnect'])
        self.assertFalse(errors,errors)
