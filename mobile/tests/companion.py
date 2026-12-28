"""Use the built local phone bundle, fictional member and mocked SDK only."""
from test_public_tour import BASE, PublicTour as _PublicTour
from playwright.sync_api import expect

class Device(_PublicTour):
    def test_member_companion(self):
        self.fixture()
        p=self.p
        p.set_viewport_size({'width':390,'height':844})
        requested=[]
        p.on('request',lambda req:requested.append(req.url))
        p.goto(BASE+'/index.html')
        gate=p.locator('#beta-access')
        expect(gate.locator('h1')).to_have_text('Member sign in')
        expect(gate.locator('[href*="trial"]')).to_have_count(0)
        p.evaluate('verifyFixture(null)')
        expect(gate.locator('h1')).to_have_text('Membership inactive')
        gate.get_by_role('button',name='Data & privacy').click()
        expect(p.locator('#mr-privacy-request')).to_be_visible()
        expect(p.locator('#mr-privacy-plan-tools')).to_be_hidden()
        expect(p.locator('#metrics')).to_have_count(0)
        p.keyboard.press('Escape')
        p.evaluate("""window.fixtureSource='<script>window.untrusted=true</script>';verifyFixture('founding')""")
        expect(p.locator('#beta-plan')).to_be_enabled()
        assert not p.evaluate('window.untrusted')
        p.evaluate("sessionStorage.setItem('fixtureOwner','founding')")
        p.locator('#family-trial').click()
        expect(p.locator('html')).not_to_have_attribute('data-locked','')
        assert 'family-learning.html?access=trial' in p.url
        p.get_by_role('link',name='← Money Reboot').click()
        expect(p.locator('#beta-plan')).to_be_enabled()
        self.assertFalse([url for url in requested if 'billing' in url or 'stripe' in url or 'trial.html' in url or 'plaid' in url])
