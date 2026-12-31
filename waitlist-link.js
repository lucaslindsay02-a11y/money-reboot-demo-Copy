// Keep campaign attribution limited to the source channel.
(()=>{
  const source=(new URLSearchParams(location.search).get('utm_source')||'direct').toLowerCase();
  for(const link of document.querySelectorAll('a[href="trial.html"],a[href="trial.html?example=payday"],a[href^="index.html"],a[href^="welcome.html"],a[href^="payday-checklist.html"]')){
    if(source==='direct')continue;
    const url=new URL(link.href);
    if(url.origin!==location.origin)continue;
    url.searchParams.set('utm_source',['instagram','ig','facebook','fb'].includes(source)?source:'other');
    link.href=url.pathname.split('/').pop()+url.search+url.hash;
  }
})();
