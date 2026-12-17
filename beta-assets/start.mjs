// The guide edits only the selected category. Sample purchases still go
// through the ordinary review dialog and its duplicate checks.
export function mountStart({cloud,period,review,plan,usd}) {
  const overview=document.querySelector('.mr-overview');
  const hero=overview.querySelector('.mr-hero');
  const reopen=document.createElement('button');
  reopen.className='mr-btn';
  reopen.id='start-open';
  reopen.textContent='Quick start';
  hero.querySelector('.mr-hero-actions').prepend(reopen);
  const guide=document.createElement('section');
  guide.id='start-guide';
  guide.setAttribute('aria-labelledby','start-title');
  guide.innerHTML=`
    <div class="start-top">
      <div><span id="start-step"></span><span id="start-track" aria-hidden="true"><i></i><i></i><i></i></span></div>
      <button type="button" id="start-skip">Skip guide</button>
    </div>
    <div class="start-layout">
      <div>
        <h2 id="start-title" tabindex="-1"></h2>
        <p id="start-copy"></p>
        <form id="start-form">
          <div id="start-fields">
            <label>Category<select id="start-category"></select></label>
            <label>Monthly limit ($)<input id="start-limit" type="number" required min="0" max="1000000000000" step="0.01" inputmode="decimal"></label>
          </div>
          <button id="start-next" type="submit"></button>
        </form>
      </div>
      <div class="start-summary" role="status" aria-live="polite" aria-atomic="true">
        <div id="start-caption"></div>
        <strong id="start-number"></strong>
        <div class="start-meter" aria-hidden="true"><div></div></div>
        <p id="start-detail"></p>
      </div>
    </div>`;
  overview.prepend(guide);
  const find=id=>guide.querySelector('#start-'+id);
  const category=find('category'),limit=find('limit'),next=find('next'),title=find('title');
  category.append(...Array.from(document.querySelector('#budget select').options,o=>o.cloneNode(true)));
  // Reuse the same guide from the beta navigation instead of launching
  // the legacy demo wizard, which replaces an entire local document.
  const setup=[...document.querySelectorAll('#nav .ess-nav')].find(el=>el.textContent.includes('Get Started'));
  setup?.addEventListener('click',event=>{
    event.stopImmediatePropagation();
    document.querySelector('#nav button[onclick*="all"]')?.click();
    if(available)reopen.click();
    else if(!plan.hidden)plan.focus();
  },true);
  const storage='mr-guest-quick-start-v1';
  let context,month,step,hidden,available,needsReview,connected,base;
  const current=()=>cloud.contextVersion()===context && month===period.value;
  function remember(value){
    if(!cloud.betaState().signedIn)try{localStorage.setItem(storage,value)}catch{}
  }
  function fill(){
    base=data.budget[month]?.[category.value];
    limit.value=base??'';
    preview();
  }
  function preview(){
    const totals=window.moneyRebootBudget(data.tx,month);
    const spent=totals.categories[category.value]||0;
    const budget=limit.valueAsNumber;
    const valid=limit.validity.valid && Number.isFinite(budget);
    const editing=step===1;
    const used=editing?spent:totals.spending;
    const max=editing?budget:totals.income;
    const diff=editing?(Math.round(budget*100)-Math.round(spent*100))/100:totals.remaining;
    const empty=editing&&!valid;
    const over=!empty&&diff<0;
    find('caption').textContent=editing?category.value+' this month':'Income minus expenses';
    find('number').textContent=empty?usd(spent)+' spent':usd(Math.abs(diff))+
      (over?(editing?' over limit':' short'):(editing?' left':' remaining'));
    find('detail').textContent=editing?
      (empty?'Enter a limit to see what would be left.':usd(spent)+' spent out of '+usd(budget)):
      usd(totals.income)+' income − '+usd(totals.spending)+' spending';
    guide.querySelector('.start-meter div').style.width=(empty?0:max?Math.min(100,100*used/max):used?100:0)+'%';
    guide.classList.toggle('start-over',over);
    if(editing)next.textContent=valid&&budget===base?'Keep this limit':'Set limit';
  }
  function display(){
    guide.hidden=hidden||!available;
    hero.hidden=!guide.hidden;
    reopen.hidden=!available;
    if(guide.hidden)return;
    const state=cloud.betaState();
    find('step').textContent='Quick start · '+step+' of 3';
    find('track').querySelectorAll('i').forEach((el,i)=>el.classList.toggle('filled',i<step));
    find('fields').hidden=step!==1;
    category.disabled=limit.disabled=step!==1||state.busy;
    next.disabled=state.busy;
    find('skip').textContent=step===3?'Close':'Skip guide';
    if(step===1){
      title.textContent='Set a spending limit';
      find('copy').textContent='Try a budget with fictional numbers. Change the limit to see how much room you have left.';
    }else if(step===2){
      title.textContent='Check the sample purchases';
      find('copy').textContent='Match purchases you already entered. Add new ones separately or skip them. Only new purchases increase spending.';
      next.textContent=connected?'Review purchases':'Connect sample bank';
    }else{
      title.textContent='See where you stand';
      find('copy').textContent='This estimate uses only the income and expenses recorded for the month. '+
        (state.active?(state.dirty||state.needsIdentityUpgrade?'Save your changes to keep them across devices.':'Your plan is saved to your account.'):'Your demo stays in this browser.');
      next.textContent=state.active&&(state.dirty||state.needsIdentityUpgrade)?'Save to Cloud':'Finish';
    }
    preview();
  }
  function finish(){
    hidden=true;
    remember('done');
    display();
    reopen.focus({preventScroll:true});
  }
  find('skip').onclick=finish;
  reopen.onclick=()=>{
    if(!available)return;
    hidden=false;step=1;category.value='Food';fill();display();title.focus();
  };
  category.onchange=fill;
  limit.oninput=preview;
  find('form').onsubmit=event=>{
    event.preventDefault();
    const state=cloud.betaState();
    if(!available||!current()||guide.hidden||state.busy||window.moneyRebootRecoveryPending?.())return;
    if(step===1){
      if(!limit.reportValidity())return;
      const value=limit.valueAsNumber;
      if(base!==data.budget[month]?.[category.value]){fill();return;}
      if(value!==base){
        (data.budget[month]??={})[category.value]=value;
        if(!window.save()){
          find('copy').textContent='Browser storage is unavailable. This change will be lost after a refresh.';
          return;
        }
      }
      step=needsReview?2:3;
      remember(step===2?month+'-2':'done');
      display();title.focus();
    }else if(step===2){
      review.click();
    }else if(state.active&&(state.dirty||state.needsIdentityUpgrade)){
      plan.click();
    }else finish();
  };
  return ({state,bank,remaining,recovery})=>{
    const enabled=!recovery&&!!period.value&&(!state.signedIn||state.active);
    const changed=!current()||available!==enabled;
    available=enabled;
    connected=!!bank;
    needsReview=!bank||(bank.month===period.value&&remaining>0);
    if(changed){
      context=cloud.contextVersion();month=period.value;
      let saved;
      if(!state.signedIn)try{saved=localStorage.getItem(storage)}catch{}
      hidden=saved==='done'||!bank||bank.month!==month||!remaining;
      step=saved===month+'-2'&&needsReview?2:1;
      category.value='Food';
      limit.value='';
      if(available)fill();
    }
    if(!available){
      base=undefined;
      limit.value='';
      find('number').textContent=find('detail').textContent='';
      guide.querySelector('.start-meter div').style.width='0%';
    }
    else if(step===1&&base!==data.budget[month]?.[category.value])fill();
    else if(!changed&&step===2&&!needsReview){
      step=3;
      remember('done');
    }
    else if(step===3&&needsReview)step=2;
    display();
  };
}
