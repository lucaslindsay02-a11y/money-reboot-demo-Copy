
(() => {
  "use strict";
  const nav=document.querySelector("#nav");
  const header=nav?.closest("header");
  if(!nav || !header || !document.body || document.getElementById("mr-mobile-nav-toggle"))return;

  const allButtons=Array.from(nav.children).filter(el=>el.tagName==="BUTTON");
  if(allButtons.length<10)return;

  function identify(button){
    if(button.classList.contains("pro-nav-button"))return "pro";
    if(button.classList.contains("mr5-review-tab"))return "review";
    if(button.classList.contains("mr-paycheck-tab"))return "paycheck";
    const label=(button.textContent||"").trim().toLowerCase();
    if(label.includes("bills calendar"))return "bills";
    if(label.includes("savings coach"))return "coach";
    if(label.includes("get started"))return "setup";
    const inline=button.getAttribute("onclick")||"";
    const match=inline.match(/view\(['"]([^'"]+)['"]/);
    if(match)return match[1];
    return "other";
  }

  const classification={
    all:"main",review:"main",pro:"main",
    transactions:"tracking",budgets:"tracking",bills:"tracking",subs:"tracking",
    goals:"planning",paycheck:"planning",debts:"planning",payoff:"planning",worth:"planning",
    flow:"insights",insights:"insights",coach:"insights",setup:"insights"
  };
  const byKey=new Map();
  for(const btn of allButtons)byKey.set(identify(btn),btn);
  if(!byKey.has("all") || !byKey.has("transactions") || !byKey.has("pro"))return;

  const main=document.createElement("div");
  main.className="mr-nav-main";
  main.setAttribute("aria-label","Main pages");
  const mainOrder=["all","review"];
  for(const key of mainOrder){
    const btn=byKey.get(key);
    if(btn)main.appendChild(btn);
  }

  const definitions=[
    {id:"tracking",title:"Track money",hint:"Everyday",keys:["transactions","budgets","bills","subs"]},
    {id:"planning",title:"Plan ahead",hint:"Goals & debt",keys:["paycheck","goals","debts","payoff","worth"]},
    {id:"insights",title:"Insights & help",hint:"Learn & improve",keys:["flow","insights","coach","setup"]}
  ];
  let restored=null;
  try{
    const existing=JSON.parse(localStorage.getItem("mr-navigation-sections-v1")||"null");
    if(existing && typeof existing==="object" && !Array.isArray(existing))restored=existing;
  }catch(_){}
  const sections=[];
  for(const section of definitions){
    const details=document.createElement("details");
    details.className="mr-nav-section";
    details.dataset.section=section.id;
    details.open=restored?restored[section.id]===true:section.id==="tracking";
    const summary=document.createElement("summary");
    summary.className="mr-nav-summary";
    const title=document.createElement("span");
    title.textContent=section.title;
    const indicator=document.createElement("span");
    indicator.className="mr-nav-chevron";
    indicator.setAttribute("aria-hidden","true");
    indicator.textContent="⌄";
    summary.append(title,indicator);
    details.append(summary);
    const items=document.createElement("div");
    items.className="mr-nav-items";
    for(const key of section.keys){
      const btn=byKey.get(key);
      if(btn)items.appendChild(btn);
    }
    details.append(items);
    sections.push(details);
  }
  // Keep any future or unrecognized feature discoverable, rather than hiding it.
  const accounted=new Set(["pro",...mainOrder,...definitions.flatMap(d=>d.keys)]);
  const others=allButtons.filter(btn=>!accounted.has(identify(btn)));
  if(others.length){
    const more=document.createElement("details");
    more.className="mr-nav-section";
    more.dataset.section="more";
    const label=document.createElement("summary");
    label.className="mr-nav-summary";
    label.textContent="More tools";
    const row=document.createElement("div");
    row.className="mr-nav-items";
    for(const btn of others)row.appendChild(btn);
    more.append(label,row);
    sections.push(more);
  }
  const start=document.createElement("p");
  start.className="mr-nav-eyebrow";
  start.textContent="WORKSPACE";
  nav.replaceChildren(start,main,...sections);

  // Pro is a quiet, dedicated footer card instead of a competing top-level tab.
  // Move the original button rather than duplicating it: its existing click
  // handlers (and the planning pages' close handlers) stay intact.
  const proButton=byKey.get("pro");
  const proCard=document.createElement("aside");
  proCard.id="mr-pro-sidebar-card";
  proCard.setAttribute("aria-label","Money Reboot Plus");
  proCard.innerHTML='<div class="mr-pro-card-eyebrow">✦ PREMIUM PLANNING</div>'+
    '<strong class="mr-pro-card-title">Money Reboot Plus</strong>'+
    '<p class="mr-pro-card-desc">Compare free and Plus features.</p>';
  proButton.innerHTML='<span aria-hidden="true">✦</span> Explore Plus <span class="mr-pro-nav-arrow" aria-hidden="true">↗</span>';
  proButton.setAttribute("aria-label","View Money Reboot Plus features and planned pricing");
  proCard.append(proButton);
  header.append(proCard);

  const menu=document.createElement("button");
  menu.type="button";
  menu.id="mr-mobile-nav-toggle";
  menu.className="mr-mobile-nav-toggle";
  menu.setAttribute("aria-controls","nav");
  menu.setAttribute("aria-expanded","false");
  menu.setAttribute("aria-label","Open navigation menu");
  menu.innerHTML='<span class="mr-menu-icon" aria-hidden="true">☰</span><span>Menu</span>';
  header.insertBefore(menu,nav);

  function isMobile(){return window.matchMedia?.("(max-width: 800px)")?.matches??false;}
  function persist(){
    const state={};
    for(const item of sections)state[item.dataset.section]=item.open;
    try{localStorage.setItem("mr-navigation-sections-v1",JSON.stringify(state))}catch(_){}
  }
  function syncSelection(){
    for(const section of sections){
      const active=!!section.querySelector("button.active");
      section.classList.toggle("mr-nav-has-active",active);
      if(active)section.open=true;
    }
  }
  function closeMenu(focusMenu=false){
    nav.classList.remove("mr-mobile-nav-open");
    menu.setAttribute("aria-expanded","false");
    menu.setAttribute("aria-label","Open navigation menu");
    if(focusMenu)menu.focus();
  }
  function toggleMenu(){
    const open=nav.classList.toggle("mr-mobile-nav-open");
    menu.setAttribute("aria-expanded",String(open));
    menu.setAttribute("aria-label",open?"Close navigation menu":"Open navigation menu");
    if(open)syncSelection();
  }
  menu.addEventListener("click",toggleMenu);
  proButton.addEventListener("click",()=>{
    syncSelection();
    if(isMobile())closeMenu();
  });
  for(const details of sections){
    details.addEventListener("toggle",()=>{
      if(details.open && isMobile()){
        for(const other of sections)if(other!==details)other.open=false;
      }
      persist();
    });
  }
  nav.addEventListener("click",event=>{
    const btn=event.target.closest("button");
    if(!btn || !nav.contains(btn))return;
    const parent=btn.closest(".mr-nav-section");
    if(parent)parent.open=true;
    syncSelection();
    if(isMobile())closeMenu();
  });
  const oldView=window.view;
  if(typeof oldView==="function"){
    window.view=function(...args){
      const value=oldView.apply(this,args);
      syncSelection();
      if(isMobile())closeMenu();
      return value;
    };
  }
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape" && nav.classList.contains("mr-mobile-nav-open")){
      closeMenu(true);
    }
  });
  document.addEventListener("pointerdown",event=>{
    if(!nav.classList.contains("mr-mobile-nav-open"))return;
    if(!header.contains(event.target))closeMenu();
  });
  window.addEventListener("resize",()=>{if(!isMobile())closeMenu();});
  syncSelection();
  document.body.classList.add("mr-nav-ready");
})();
