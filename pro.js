/**
 * Money Reboot Plus — public read-only comparison page.
 * There is NO active billing or verified paid entitlement yet.
 * No premium tools are mounted. Never implement unlock via localStorage.
 */
(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const $$ = (selector, root=document) => Array.from(root.querySelectorAll(selector));
  const nav = $("#nav"), metrics=$("#metrics"), main=$("main");
  if (!nav || !metrics || !main || typeof window.view !== "function") return;
  if ($("#pro-command-center") || nav.querySelector(".pro-nav-button")) return;

  const tab = document.createElement("button");
  tab.type="button";
  tab.className="pro-nav-button";
  tab.setAttribute("aria-label","View Money Reboot Plus plans and features");
  tab.innerHTML='<span aria-hidden="true">✦</span> Money Reboot Plus <span class="pro-nav-pill">Plus</span>';
  nav.insertBefore(tab,nav.children[1]||null);

  const panel=document.createElement("div");
  panel.id="pro-command-center";
  panel.className="mr-plus-offer";
  panel.hidden=true;
  panel.setAttribute("aria-label","Money Reboot Basic and Plus subscription comparison");
  panel.innerHTML="\n<section class=\"mr-plus-hero\" aria-labelledby=\"mr-plus-headline\">\n  <div class=\"mr-plus-hero-copy\">\n    <div class=\"mr-plus-eyebrow\"><span aria-hidden=\"true\">✦</span> MONEY REBOOT PLUS <span class=\"mr-plus-lock-label\">Premium features locked</span></div>\n    <h2 id=\"mr-plus-headline\">Your money. Your choice of plan.</h2>\n    <p>Money Reboot Basic covers everyday money management. Money Reboot Plus includes everything in Basic, plus advanced planning tools and Reboot AI. Both are planned paid subscriptions.</p>\n    <p class=\"mr-plus-launch-note\" role=\"status\"><span aria-hidden=\"true\">🔒</span> Both subscriptions are coming soon. Until secure billing and access checks are finished, the app is a fictional-data beta. No real customer charges.</p>\n  </div>\n  <div class=\"mr-plus-price\">\n    <span>PLANNED MONTHLY PRICES</span>\n    <div class=\"mr-plus-price-tier\">\n      <span>Money Reboot Basic</span>\n      <strong>$9.99<small>/month</small></strong>\n    </div>\n    <div class=\"mr-plus-price-tier mr-plus-price-tier-featured\">\n      <span>Money Reboot Plus</span>\n      <strong>$14.99<small>/month</small></strong>\n    </div>\n    <p class=\"mr-plus-tax-note\">Plus includes Basic. Stripe Tax will calculate applicable sales tax at checkout once tax setup is complete.</p>\n    <div class=\"mr-plus-not-available\" aria-label=\"Subscriptions coming soon\">Subscriptions coming soon</div>\n  </div>\n</section>\n<section class=\"mr-plus-comparison\" aria-labelledby=\"mr-plus-compare-title\">\n  <div class=\"mr-plus-section-heading\">\n    <h2 id=\"mr-plus-compare-title\">Compare Basic and Plus</h2>\n    <p>Basic unlocks the everyday money-management app; Plus includes all Basic tools and adds the advanced features below. Neither tier is for sale yet.</p>\n  </div>\n  <div class=\"mr-plus-plans\">\n    <article class=\"mr-plus-plan mr-plus-basic\" aria-labelledby=\"mr-plus-basic-title\">\n      <div class=\"mr-plus-plan-head\">\n        <span class=\"mr-plus-plan-type\">MONEY REBOOT BASIC • $9.99/MO</span>\n        <h3 id=\"mr-plus-basic-title\">Money Reboot Basic</h3>\n        <p>Core money-management features included with the planned $9.99/month Basic subscription.</p>\n      </div>\n      <ul class=\"mr-plus-features\">\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Transaction tracking</strong><small>Record income and spending manually.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Monthly budgets</strong><small>Set category limits and track spending.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Savings goals and debt tracking</strong><small>Record targets, balances, and APRs.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Subscriptions and net worth</strong><small>Track recurring costs and entered assets.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Spending insights and monthly review</strong><small>Understand your manually entered finances.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✓</span><div><strong>Paycheck and basic payoff planners</strong><small>Explore budgets and single-debt payoff estimates.</small></div></li>\n      </ul>\n      <div class=\"mr-plus-plan-footer\">Basic subscription at launch • $9.99/month</div>\n    </article>\n    <article class=\"mr-plus-plan mr-plus-premium\" aria-labelledby=\"mr-plus-premium-title\">\n      <div class=\"mr-plus-plan-head\">\n        <span class=\"mr-plus-plan-type\">MONEY REBOOT PLUS • $14.99/MO</span>\n        <h3 id=\"mr-plus-premium-title\">Your Plus upgrades <span aria-label=\"Locked\">🔒</span></h3>\n        <p>Exclusive advanced planning tools. Locked without a verified Plus subscription.</p>\n      </div>\n      <ul class=\"mr-plus-features\">\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Reboot AI guided insights</strong><small>Ask questions about fictional entries and see calculation-based answers.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Future balance predictor</strong><small>Illustrative cash projections over 30, 60, or 90 days.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Advanced what-if planner</strong><small>Compare hypothetical income increases, spending cuts, and new bills.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Money Momentum Score</strong><small>See an educational progress score based on entered finances.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Advanced debt freedom planner</strong><small>Compare avalanche and snowball payoff methods.</small></div></li>\n        <li><span class=\"mr-plus-symbol\" aria-hidden=\"true\">✦</span><div><strong>Goal autopilot planner</strong><small>Calculate hypothetical monthly contributions toward savings goals.</small></div></li>\n      </ul>\n      <div class=\"mr-plus-plan-footer mr-plus-premium-footer\"><span aria-hidden=\"true\">🔒</span> All Plus tools locked until paid access is available</div>\n    </article>\n  </div>\n</section>\n<section class=\"mr-plus-difference\" aria-labelledby=\"mr-plus-difference-title\">\n  <h2 id=\"mr-plus-difference-title\">What Plus adds to Basic</h2>\n  <p>Basic subscribers can track spending, budgets, goals and debt. Only Plus subscribers will be able to <strong>launch Reboot AI, generate advanced future forecasts, run premium what-if scenarios, and use the Plus-only score and planning calculators.</strong></p>\n  <p class=\"mr-plus-future\"><strong>Still in development:</strong> Open-ended generative AI chat, bank connections, smart reminders, and paid subscription checkout are not currently live. They are not being presented as active Plus benefits.</p>\n</section>\n<p class=\"mr-plus-legal\">Money Reboot is currently a fictional-data beta. Planned subscriptions: Basic $9.99/month and Plus $14.99/month; Plus includes Basic. Applicable sales tax is determined by Stripe Tax after required business registrations and configuration. No payments are being collected. Signing in does not unlock either tier; paid access will require secure server-side subscription verification.</p>\n";
  metrics.before(panel);

  const originalView=window.view;
  const heading=$("main > h1");
  const regularTitle=heading?.textContent||"Your money. In focus.";

  function openPlus(){
    const first=nav.querySelector("button:not(.pro-nav-button)");
    originalView("all",first);
    main.classList.add("mr-plus-marketing-open");
    panel.hidden=false;
    $$("#nav button").forEach(button=>{
      button.classList.remove("active");
      button.setAttribute("aria-current","false");
    });
    tab.classList.add("active");
    tab.setAttribute("aria-current","page");
    if(heading)heading.textContent="Money Reboot Plus";
    if(typeof window.scrollTo==="function")window.scrollTo({top:0,behavior:"auto"});
  }

  // Use the shared navigation pipeline so other planning screens close.
  tab.addEventListener("click",()=>window.view("pro",tab));
  window.view=function(id,button){
    if(id==="pro"){openPlus();return;}
    main.classList.remove("mr-plus-marketing-open");
    panel.hidden=true;
    tab.classList.remove("active");
    tab.setAttribute("aria-current","false");
    if(heading&&heading.textContent==="Money Reboot Plus")heading.textContent=regularTitle;
    return originalView(id,button);
  };
})();
