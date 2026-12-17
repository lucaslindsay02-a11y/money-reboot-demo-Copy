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
                    expect(page.locator('#transactions tr[data-sample-expense]')).to_have_count(1)
                    expect(page.locator('#mr-recent')).to_contain_text('Touchstone Climbing')
                    self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"),width)
                    page.locator('#beta-review').click()
                    page.on('dialog',lambda d:d.accept())
                    page.locator('#beta-remove').click()
                    expect(page.locator('#metrics')).to_contain_text('$2,330.00')
                    expect(page.locator('#transactions tr[data-sample-expense]')).to_have_count(0)
                    expect(page.locator('#mr-recent')).not_to_contain_text('Touchstone Climbing')
                    self.assertEqual(errors,[])
                    page.close()
            browser.close()

    def test_customer_scenarios(self):
        """Isolated browser plans exercise the dashboard and actual editor."""
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width": 1366, "height": 900}, locale="en-US")
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(5000)
            page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
            month = page.input_value("#month")

            def plan(income, expenses, choices):
                page.evaluate("""({income, expenses, choices, month}) => {
                  data.tx = expenses.map((amount,i) => ({
                    name:'Purchase '+i, category:'Other', type:'Expense', amount, date:month+'-02'
                  }));
                  if (income) data.tx.push({name:'Pay',type:'Income',category:'Other',amount:income,date:month+'-01'});
                  data.sampleChecking = {month, choices};
                  data.budget = {[month]:{Other:78.49}};
                  save();
                }""",dict(income=income, expenses=expenses, choices=choices, month=month))

            def totals(spent, balance):
                cards = page.locator("#metrics .card .value")
                expect(cards.nth(1)).to_have_text(spent)
                expect(cards.nth(2)).to_have_text(balance)

            skip = ["skip"] * 3
            added = ["skip","separate","skip"]
            plan(0, [], skip)
            totals("$0.00","$0.00")
            plan(0.30, [0.10,0.20], skip)
            totals("$0.30","$0.00")
            plan(0, [], added)
            totals("$78.50","-$78.50")
            expect(page.locator("#mr-recent")).to_contain_text("Touchstone Climbing")
            expect(page.locator("#mr-health")).to_contain_text("$0.01 over")
            expect(page.locator("#transactions tr")).to_have_count(1)
            page.locator("#mr-see-tx").click()
            page.select_option("#mr-tx-filter","Income")
            expect(page.locator("#mr-tx-count")).to_have_text("0 of 1 shown")
            page.select_option("#mr-tx-filter","Expense")
            page.fill("#mr-tx-search","climbing")
            expect(page.locator("#mr-tx-count")).to_have_text("1 of 1 shown")
            expect(page.locator("#transactions .mr-edit-tx")).to_have_count(0)
            page.get_by_role("button", name="Review Touchstone Climbing").click()
            expect(page.locator("#beta-sheet")).to_be_visible()
            page.locator("#beta-close").click()
            page.fill("#mr-tx-search","")
            page.select_option("#mr-tx-filter","all")
            plan(100, [10], added)
            totals("$88.50","$11.50")
            page.get_by_role("button",name="Edit Purchase 0").click()
            page.fill("#mr-edit-amount","78.50")
            page.locator('#mr-edit-form button[type="submit"]').click()
            page.reload()
            totals("$78.50","$21.50")
            expect(page.locator("#beta-review")).to_have_text("Review 1 transaction")
            expect(page.locator("#transactions [data-sample-expense]")).to_have_count(0)
            expect(page.locator("#transactions tr")).to_have_count(2)
            page.locator("#beta-review").click()
            page.get_by_text("Match existing",exact=True).click()
            page.locator("#beta-apply").click()
            page.reload()
            totals("$78.50","$21.50")
            expect(page.locator("#beta-review")).to_have_text("View bank review")
            plan(100, [78.50,78.50], added)
            totals("$157.00","-$57.00")
            expect(page.locator("#beta-review")).to_have_text("Review 1 transaction")
            plan(100, [], added)
            other = "2025-01" if month != "2025-01" else "2025-02"
            page.evaluate("""v=>{const m=document.querySelector('#month');m.value=v;m.dispatchEvent(new Event('change'))}""",other)
            totals("$0.00","$0.00")
            expect(page.locator("#transactions tr")).to_have_count(0)
            expect(page.locator("#mr-recent")).not_to_contain_text("Touchstone")
            page.reload()
            page.evaluate("""v=>{const m=document.querySelector('#month');m.value=v;m.dispatchEvent(new Event('change'))}""",month)
            tracking = page.locator('#nav details[data-section="tracking"]')
            if not tracking.evaluate("el => el.open"):
                tracking.locator("summary").click()
            page.locator("#nav .mr5-review-tab").click()
            for amount, expected in [(80.15, False), (80.16, True), (80.17, True)]:
                plan(100, [amount], skip)
                page.evaluate("m=>{data.budget[m].Other=100.20;save()}",month)
                self.assertEqual("80% of your budget used" in page.locator("#mr5-alerts").text_content(), expected, amount)
            plan(0.30, [0.10,0.20], skip)
            expect(page.locator("#mr5-month-story")).to_contain_text("matched")
            expect(page.locator("#clarity-month-result")).to_contain_text("matched")
            self.assertEqual(errors,[])
            browser.close()
