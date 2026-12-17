// Both the static example and the editor compare monthly limits with recorded
// income. No ledger access or storage. Round dollars to cents before summing.
(()=>{
  const cents=n=>Math.round(n*100);
  const amount=n=>(n/100).toLocaleString('en-US',{style:'currency',currency:'USD',minimumFractionDigits:n%100?2:0});
  const colors=['#69e9ae','#8cc6ff','#ffc984','#c2a8ff','#f7a7b7','#67dbdf','#f5ee99'];
  function share(value,total){
    if(!total)return '—';
    const ratio=value/total*100;
    if(value && ratio<0.1)return '<0.1%';
    if(value!==total && Math.round(ratio*10)===1000)return value<total?'<100%':'>100%';
    return ratio.toLocaleString('en-US',{maximumFractionDigits:1})+'%';
  }
  function paint(panel,income,rows){
    const total=cents(income);
    const items=rows.filter(r=>r.limit!==null).map(r=>[r.category,cents(r.limit)]);
    const planned=items.reduce((sum,[,value])=>sum+value,0);
    const remainder=total-planned;
    panel.replaceChildren();
    function add(parent,tag,value){
      const node=document.createElement(tag);
      node.textContent=value;
      parent.append(node);
      return node;
    }
    add(panel,'p',!total?'Record income this month to see percentages.':
      !items.length?'Set a category limit to see its share of your '+amount(total)+' income.':
      share(planned,total)+' of your '+amount(total)+' income is budgeted.');
    if(!total||!items.length)return;
    const bar=add(panel,'div','');
    bar.className='shares-bar';
    bar.setAttribute('aria-hidden','true');
    const list=add(panel,'ul','');
    function line(name,value,color,include=true){
      if(include && value){
        const segment=add(bar,'i','');
        segment.style.flexGrow=String(value);
        segment.style.background=color;
      }
      const li=add(list,'li','');
      add(li,'i','').style.background=color;
      add(li,'span',name);
      add(li,'span',amount(value));
      add(li,'strong',share(value,total));
      return li;
    }
    items.forEach(([name,value],i)=>line(name,value,colors[i%colors.length]));
    const end=line(remainder<0?'Over income':'Unallocated',Math.abs(remainder),remainder<0?'#ffaf96':'#82918e',remainder>=0);
    if(remainder<0)end.className='shares-over';
    add(panel,'small',remainder<0?'Your limits exceed this month’s income. The bar shows how the total budget is split.':
      'Unallocated income may still need to cover bills or savings.');
  }
  window.moneyRebootShares={paint,share};
})();
