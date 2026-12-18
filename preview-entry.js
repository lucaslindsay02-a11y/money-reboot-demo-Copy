/* Allowlisted public preview journeys. Navigation only; no automatic writes, payment, or auth actions. */
(() => {
  "use strict";
  if(document.documentElement?.dataset?.mode==="app")return;
  const params=new URLSearchParams(window.location.search);
  if(params.getAll("preview").length!==1 || window.location.hash || params.has("code") || params.has("error") || window.moneyRebootRecoveryPending?.())return;
  const route=params.get("preview");
  const targets={
    budget:()=>Array.from(document.querySelectorAll("#nav button.ess-nav")).find(b=>b.textContent.includes("Get Started")),
    paycheck:()=>document.querySelector("#nav .mr-paycheck-tab"),
    plus:()=>document.querySelector("#mr-pro-sidebar-card .pro-nav-button")
  };
  if(!Object.prototype.hasOwnProperty.call(targets,route))return;
  const target=targets[route]();
  if(!target)return;
  target.click();
  const heading=document.querySelector("main > h1");
  if(heading){heading.setAttribute("tabindex","-1");heading.focus({preventScroll:true});}
})();
