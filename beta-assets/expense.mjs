// Keep the shared expense form and its normal ledger save path.
export function mountExpense({cloud,usd,project}){
  const $=s=>document.querySelector(s);
  const dialog=$('#mr5-expense-dialog'), form=$('#mr5-expense-form');
  const quick=$('#mr5-quick'), amount=$('#mr5-amount'), date=$('#mr5-date');
  const description=$('#mr5-description'), category=$('#mr5-category');
  const add=document.createElement('button');
  add.id='beta-expense';
  add.type='button';
  add.className='mr-btn mr-btn-primary';
  add.textContent='＋ Add expense';
  add.setAttribute('aria-haspopup','dialog');
  add.onclick=()=>quick.click();
  const title=form.querySelector('h2');
  title.id='expense-title';
  dialog.setAttribute('aria-labelledby',title.id);
  form.querySelector('.mr5-dialog-head p').remove();
  description.required=false;
  description.placeholder='e.g. Lunch';
  $('label[for="mr5-description"]').textContent='Description (optional)';
  const choices=document.createElement('fieldset');
  choices.id='expense-choices';
  choices.innerHTML='<legend>Category</legend>';
  for(const option of category.options){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=option.value;
    button.onclick=()=>{category.value=option.value;preview()};
    choices.append(button);
  }
  $('label[for="mr5-category"]').remove();
  category.hidden=true;
  amount.after(choices);
  const status=document.createElement('p');
  status.id='expense-impact';
  status.setAttribute('role','status');
  choices.after(status);
  const note=form.querySelector('.mr5-form-note');
  const buttons=form.querySelector('.mr5-form-buttons');
  $('#mr5-cancel').remove();
  buttons.prepend(buttons.querySelector('[value="save"]'));
  buttons.querySelector('[value="again"]').textContent='Save & add another';
  date.min='1900-01-01';
  date.max='2200-12-31';
  amount.autofocus=true;
  function preview(){
    for(const button of choices.querySelectorAll('button')){
      button.setAttribute('aria-pressed',String(button.textContent===category.value));
    }
    status.textContent='';
    status.classList.remove('over');
    if(!date.validity.valid||!amount.validity.valid)return;
    const totals=project({date:date.value,category:category.value,type:'Expense',amount:amount.valueAsNumber});
    const row=totals.budgets.find(r=>r.category===category.value && r.limit!==null);
    const left=row?row.remaining:totals.remaining;
    status.classList.toggle('over',left<0);
    const scope=row?category.value+' budget':'monthly income';
    status.textContent=usd(Math.abs(left))+(left<0?' over ':' left in ')+scope+' after saving';
  }
  form.addEventListener('input',preview);
  let context;
  function reset(){
    dialog.close();
    form.reset();
    status.textContent='';
    note.textContent='';
    context=undefined;
  }
  function refresh(){
    const state=cloud.betaState();
    const blocked=(state.busy&&!state.sync?.writing)||(state.signedIn&&!state.active)||!!window.moneyRebootRecoveryPending?.();
    if(dialog.open&&(blocked||context!==cloud.contextVersion()))reset();
    quick.disabled=add.disabled=blocked;
    if(!add.isConnected)$('#month-meter')?.after(add);
  }
  quick.addEventListener('click',()=>{
    context=cloud.contextVersion();
    form.reset();
    note.textContent=cloud.isActive()?(cloud.betaState().sync?.auto?'Added purchases save automatically.':'Adds to your draft. Select Save to Cloud to keep your changes.'):'Fictional purchases only. Saved in this browser.';
  },true);
  quick.addEventListener('click',preview);
  form.addEventListener('submit',event=>{
    refresh();
    if(!dialog.open||quick.disabled){
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if(!description.value.trim())description.value=category.value;
  },true);
  form.addEventListener('submit',()=>{
    if(dialog.open && !amount.value){
      preview();
      note.textContent=$('#mr5-toast').textContent;
    }
  });
  dialog.addEventListener('close',()=>{if(!dialog.open)reset()});
  window.addEventListener('pagehide',reset);
  return refresh;
}
