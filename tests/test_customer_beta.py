"""Run against the built static release. No login or external writes."""
import os
import unittest
from playwright.sync_api import sync_playwright, expect

class CustomerBeta(unittest.TestCase):
    def test_mobile_and_desktop(self):
        with sync_playwright() as runtime:
            browser=runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width in [390,1366]:
                with self.subTest(width=width):
                    page=browser.new_page(viewport={"width":width,"height":850})
                    errors=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))
                    page.set_default_timeout(3500)
                    page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
                    expect(page.locator('#beta-review')).to_have_text('Review 3 transactions')
                    self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"),width)
                    self.assertEqual(page.locator('#mr-billing-test-panel').count(),0)
                    page.locator('#beta-review').click()
                    page.get_by_text('Match existing',exact=True).click()
                    page.get_by_text('Add separately',exact=True).first.click()
                    page.get_by_text('Skip',exact=True).last.click()
                    page.locator('#beta-apply').click()
                    expect(page.locator('#metrics')).to_contain_text('$2,408.50')
                    page.reload()
                    expect(page.locator('#metrics')).to_contain_text('$2,408.50')
                    self.assertEqual(page.evaluate('moneyRebootApp.snapshot().tx.length'),5)
                    page.locator('#beta-review').click()
                    page.on('dialog',lambda d:d.accept())
                    page.locator('#beta-remove').click()
                    expect(page.locator('#metrics')).to_contain_text('$2,330.00')
                    self.assertEqual(errors,[])
                    page.close()
            browser.close()
