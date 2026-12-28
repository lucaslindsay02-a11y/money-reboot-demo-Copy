// Scoped to /app.html only. No Cache Storage, offline records, or background sync.
// The signed entry and all account checks must reach the server on every launch.
const retry = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0a1a12"><title>Reconnect to Money Reboot</title>
<style>
body{display:grid;min-height:100svh;place-items:center;margin:0;background:#07140f;color:#edfff7;font:1rem/1.55 system-ui}
main{max-width:22rem;padding:1.5rem}strong{color:#62f6af}h1{font-size:1.8rem;line-height:1.15}
p{color:#c2d8ce}a{display:block;padding:1rem;border-radius:1rem;font-weight:bold;background:#62f6af;color:#09251b;text-align:center;text-decoration:none}
</style><main><strong>Money Reboot</strong><h1>We couldn’t reach your plan.</h1>
<p>Check your internet connection and try again. You need to be online to see your latest budget.</p>
<a href="/app.html">Try again</a></main></html>`;

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (
    request.method !== 'GET' ||
    request.mode !== 'navigate' ||
    request.url !== self.location.origin + '/app.html'
  )
    return;
  event.respondWith(
    fetch(request, { cache: 'no-store' }).catch(
      () =>
        new Response(retry, {
          status: 503,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'Content-Security-Policy':
              "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
          },
        })
    )
  );
});

// Empty Web Push messages only. Never render provider content or navigate
// to a destination from the notification. The member entry verifies sign-in.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('Money Reboot',{
    body:'Time for your budget check-in. Take a minute to review your plan.',
    tag:'money-reboot-checkin', icon:'/brand/app-192.png',badge:'/brand/app-192.png'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const url=self.location.origin+'/app.html';
    for(const win of await self.clients.matchAll({type:'window'})){
      if(win.url===url) return win.focus();
    }
    return self.clients.openWindow(url);
  })());
});
