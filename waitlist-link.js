// Keep campaign attribution limited to the source channel.
(()=>{
  const source=(new URLSearchParams(location.search).get('utm_source')||'direct').toLowerCase();
  for(const link of document.querySelectorAll('[data-waitlist]')){
    if(source!=='direct')link.href='waitlist.html?utm_source='+(['instagram','ig','facebook','fb'].includes(source)?source:'other');
  }
})();
