// Keep campaign attribution limited to the source channel.
(()=>{
  const source=(new URLSearchParams(location.search).get('utm_source')||'direct').toLowerCase();
  for(const link of document.querySelectorAll('[data-waitlist],a[href^="index.html"]')){
    if(source==='direct')continue;
    const url=new URL(link.href);
    url.searchParams.set('utm_source',['instagram','ig','facebook','fb'].includes(source)?source:'other');
    link.href=url.pathname.split('/').pop()+url.search;
  }
})();
