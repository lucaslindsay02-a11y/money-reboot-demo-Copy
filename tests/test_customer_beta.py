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
            expect(page.locator("#month-meter")).to_have_text("All income spent")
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

    def test_dashboard_expense(self):
        with sync_playwright() as runtime:
            browser=runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width in (320,390,1366):
                with self.subTest(width=width):
                    page=browser.new_page(viewport={"width":width,"height":740},locale="en-US")
                    errors=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))
                    page.set_default_timeout(5000)
                    page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
                    page.click("#start-skip")
                    page.click("#beta-expense")
                    expect(page.locator("#mr5-amount")).to_be_focused()
                    month=page.input_value("#month")
                    self.assertTrue(page.input_value("#mr5-date").startswith(month))
                    save='#mr5-expense-form [value="save"]'
                    for invalid in ("0","-1","1.555"):
                        page.fill("#mr5-amount",invalid)
                        page.click(save)
                        self.assertEqual(page.evaluate("data.tx.length"),5)
                    page.fill("#mr5-amount","12.35")
                    expect(page.locator("#expense-impact")).to_contain_text("$167.65 left in Food")
                    self.assertTrue(page.locator("#mr5-expense-dialog").evaluate("d=>d.scrollWidth<=d.clientWidth"))
                    page.press("#mr5-amount","Enter")
                    expect(page.locator("#mr5-expense-dialog")).to_be_hidden()
                    expect(page.locator("#metrics")).to_contain_text("$2,857.65")
                    page.reload()
                    self.assertEqual(page.evaluate("data.tx.length"),6)
                    self.assertEqual(page.evaluate("data.tx.at(-1).name"),"Food")
                    page.click("#beta-expense")
                    page.click("#expense-choices button:text-is('Transport')")
                    page.fill("#mr5-amount","121")
                    page.fill("#mr5-description","Bus pass")
                    expect(page.locator("#expense-impact")).to_contain_text("$1.00 over Transport")
                    page.click('#mr5-expense-form [value="again"]')
                    expect(page.locator("#mr5-amount")).to_have_value("")
                    expect(page.locator("#mr5-description")).to_have_value("")
                    expect(page.locator("#mr5-category")).to_have_value("Transport")
                    page.fill("#mr5-amount","17")
                    page.keyboard.press("Escape")
                    page.click("#beta-expense")
                    expect(page.locator("#mr5-amount")).to_have_value("")
                    page.fill("#mr5-date","2032-02-29")
                    page.fill("#mr5-amount","6")
                    expect(page.locator("#expense-impact")).to_contain_text("$6.00 over monthly income")
                    page.click(save)
                    expect(page.locator("#month")).to_have_value("2032-02")
                    expect(page.locator("#metrics")).to_contain_text("-$6.00")
                    self.assertEqual(page.evaluate("data.tx.length"),8)
                    self.assertEqual(errors,[])
                    page.close()
            browser.close()

    def test_monthly_overview(self):
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width in (320,390,1366):
                with self.subTest(width=width):
                    page = browser.new_page(viewport={"width":width,"height":844},locale="en-US")
                    page.set_default_timeout(3500)
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
                    page.click("#start-skip")
                    expect(page.locator("#metrics .card")).to_have_count(3)
                    expect(page.locator("#month-meter")).to_have_text("45% of income spent")
                    expect(page.locator("#mr5-quick")).to_be_hidden()
                    expect(page.locator("#month-limits>div")).to_have_count(3)
                    expect(page.locator("#other-figures")).to_be_hidden()
                    page.click("#month-more summary")
                    expect(page.locator("#other-figures .card")).to_have_count(3)
                    expect(page.locator("#clarity-bills")).to_be_visible()
                    self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"),width)
                    page.evaluate("()=>{data.budget[document.querySelector('#month').value]={Food:0,Housing:1000,Transport:200,Other:50};save()}")
                    expect(page.locator("#month-limits>div").first).to_contain_text("$450.00 over limit")
                    expect(page.locator("#month-limits>div").nth(1)).to_contain_text("$420.00 over limit")
                    expect(page.locator("#clarity-action-title")).to_have_text("Housing is $450.00 over budget")
                    page.click("#clarity-action-button")
                    expect(page.locator("#budget")).to_be_visible()
                    for selector in ("#month-more","#month-activity",".mr-hero","#clarity-focus"):
                        expect(page.locator(selector)).to_be_hidden()
                    page.evaluate("view('all')")
                    page.evaluate("()=>{data.tx.find(t=>t.type==='Income').amount=2000;save()}")
                    expect(page.locator("#metrics")).to_contain_text("Monthly shortfall")
                    expect(page.locator("#month-meter")).to_have_text("$330.00 over income")
                    page.click("#clarity-action-button")
                    expect(page.locator("#tx")).to_be_visible()
                    page.evaluate("view('all')")
                    page.evaluate("""()=>{const el=document.querySelector('#month');
                        el.value='2035-01';el.dispatchEvent(new Event('change'))}""")
                    expect(page.locator("#month-meter")).to_have_text("No entries yet")
                    expect(page.locator("#month-limits>div")).to_have_count(0)
                    page.click("#month-activity .mr-btn >> nth=0")
                    expect(page.locator("#budget")).to_be_visible()
                    self.assertEqual(errors,[])
                    page.close()
            browser.close()

    def test_quick_start(self):
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            for width in (320,390,1366):
                with self.subTest(width=width):
                    page = browser.new_page(viewport={"width":width,"height":844},locale="en-US")
                    page.set_default_timeout(5000)
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
                    expect(page.locator("#start-number")).to_have_text("$180.00 left")
                    self.assertLessEqual(page.evaluate("document.documentElement.scrollWidth"),width)
                    before = page.evaluate("moneyRebootApp.snapshot()")
                    page.fill("#start-limit","400")
                    expect(page.locator("#start-number")).to_have_text("$20.00 over limit")
                    page.fill("#start-limit","-1")
                    page.click("#start-next")
                    expect(page.locator("#start-step")).to_contain_text("1 of 3")
                    page.click("#start-skip")
                    self.assertEqual(page.evaluate("moneyRebootApp.snapshot()"),before)
                    page.reload()
                    expect(page.locator("#start-guide")).to_be_hidden()
                    page.click("#start-open")
                    page.select_option("#start-category","Transport")
                    expect(page.locator("#start-number")).to_have_text("$120.00 left")
                    page.select_option("#start-category","Food")
                    page.fill("#start-limit","499.50")
                    page.click("#start-next")
                    page.reload()
                    expect(page.locator("#start-step")).to_contain_text("2 of 3")
                    month = page.input_value("#month")
                    before["budget"][month]["Food"] = 499.50
                    self.assertEqual(page.evaluate("moneyRebootApp.snapshot()"),before)
                    page.click("#start-next")
                    page.get_by_text("Match existing",exact=True).click()
                    page.get_by_text("Add separately",exact=True).first.click()
                    page.get_by_text("Skip",exact=True).last.click()
                    page.click("#beta-apply")
                    expect(page.locator("#start-step")).to_contain_text("3 of 3")
                    expect(page.locator("#start-number")).to_have_text("$2,791.50 remaining")
                    expect(page.locator("#start-detail")).to_contain_text("$2,408.50 spending")
                    page.click("#start-next")
                    page.reload()
                    expect(page.locator("#start-guide")).to_be_hidden()
                    expect(page.locator("#metrics")).to_contain_text("$2,791.50")
                    page.click("#start-open")
                    expect(page.locator("#start-limit")).to_have_value("499.5")
                    self.assertEqual(errors,[])
                    page.close()
            browser.close()

    def test_quick_start_private_plan(self):
        """Simulate only Supabase's client boundary. Never upload a guest record."""
        with sync_playwright() as runtime:
            browser=runtime.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page=browser.new_page(viewport={"width":390,"height":844}, locale="en-US")
            page.set_default_timeout(6000)
            errors=[]
            page.on("pageerror",lambda err: errors.append(str(err)))
            page.goto(os.getenv("MONEY_REBOOT_BASE_URL","http://127.0.0.1:8914")+"/beta.html")
            page.fill("#start-limit","111")
            guest=page.evaluate("localStorage.getItem('mr-customer-demo-v1')")
            page.evaluate("""()=>{
              const user={id:'fixture-owner'};
              window.fixtureRow=null;
              window.moneyRebootAuthClient={
                auth:{getSession:async()=>({data:{session:{user,access_token:'fixture'}}}),
                      getUser:async()=>({data:{user}})},
                from:()=>({
                  select(){return this},setHeader(){return this},
                  eq(k,v){if(fixtureRow&&fixtureRow[k]!==v)throw Error(k);return this},
                  insert(row){this.row=row;return this},
                  async single(){
                    fixtureRow={...this.row,revision:1,created_at:'2026-12-01T00:00:00Z'};
                    return {data:structuredClone(fixtureRow)}
                  },
                  update({payload}){this.payload=payload;return this},
                  async maybeSingle(){
                    if(this.payload){fixtureRow.payload=this.payload;fixtureRow.revision++}
                    return {data:structuredClone(fixtureRow)}
                  }
                })
              };
              window.dispatchEvent(new CustomEvent('moneyreboot:auth',{detail:{userId:user.id}}));
            }""")
            expect(page.locator("#start-guide")).to_be_hidden()
            expect(page.locator("#beta-plan")).to_have_text("Create sample plan")
            page.click("#beta-plan")
            expect(page.locator("#start-limit")).to_have_value("600")
            page.fill("#start-limit","475")
            page.click("#start-next")
            page.click("#start-next")
            page.get_by_text("Match existing",exact=True).click()
            page.get_by_text("Add separately",exact=True).first.click()
            page.get_by_text("Skip",exact=True).last.click()
            page.click("#beta-apply")
            expect(page.locator("#start-number")).to_have_text("$2,701.50 remaining")
            expect(page.locator("#start-next")).to_have_text("Save to Cloud")
            self.assertEqual(page.evaluate("fixtureRow.revision"),1)
            page.click("#start-next")
            expect(page.locator("#start-next")).to_have_text("Finish")
            self.assertEqual(page.evaluate("fixtureRow.revision"),2)
            self.assertEqual(page.evaluate("fixtureRow.payload.budget[fixtureRow.payload.sampleChecking.month].Food"),475)
            self.assertEqual(page.evaluate("fixtureRow.payload.tx.length"),2)
            page.click("#beta-expense")
            page.fill("#mr5-amount","78.50")
            page.fill("#mr5-date",page.input_value("#month")+"-02")
            page.click("#expense-choices button:text-is('Other')")
            expect(page.locator("#expense-impact")).to_contain_text("$2,701.50")
            page.click('#mr5-expense-form [value="save"]')
            expect(page.locator("#metrics")).to_contain_text("$2,701.50")
            expect(page.locator("#beta-review")).to_have_text("Review 1 transaction")
            self.assertEqual(page.evaluate("fixtureRow.payload.tx.length"),2)
            page.click("#beta-plan")
            expect(page.locator("#beta-plan")).to_be_hidden()
            self.assertEqual(page.evaluate("fixtureRow.payload.tx.length"),3)
            page.click("#beta-expense")
            page.fill("#mr5-description","Private draft")
            page.evaluate("window.dispatchEvent(new CustomEvent('moneyreboot:auth',{detail:{userId:null}}))")
            expect(page.locator("#start-limit")).to_have_value("600")
            expect(page.locator("#mr5-expense-dialog")).to_be_hidden()
            expect(page.locator("#mr5-description")).to_have_value("")
            self.assertEqual(page.evaluate("localStorage.getItem('mr-customer-demo-v1')"),guest)
            self.assertEqual(errors,[])
            browser.close()
