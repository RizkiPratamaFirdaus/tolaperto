const CACHE_NAME = 'to-laper-to-v59-20261207';
const RUNTIME_CACHE = 'to-laper-to-runtime-v59-20261207';
const APP_SHELL = [
  './','./index.html','./styles.css','./app.js','./pwa.js','./supabase-singleton.js',
  './notification-addon.css','./notification-addon.js','./web-push-addon.js','./native-push-addon.js','./push-config.js','./install-helper.css','./install-helper.js',
  './offline.html','./assets/logo-to-laper-to.png','./assets/header-logo.png',
  './icons/icon-192.png','./icons/icon-512.png','./icons/maskable-192.png','./icons/maskable-512.png',
  './icons/notification-monochrome-96.png','./icons/notification-monochrome-192.png','./icons/notification-monochrome-512.png',
  './apple-touch-icon.png','./favicon-32.png','./favicon-16.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_NAME);
    for(const url of APP_SHELL){try{await cache.add(url)}catch(_){}}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>![CACHE_NAME,RUNTIME_CACHE].includes(k)).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirst(req, fallbackNavigation=false){
  try{
    const res=await fetch(req);
    if(res && res.ok){
      // Clone immediately, before the original response is returned/consumed.
      const cacheCopy=res.clone();
      caches.open(RUNTIME_CACHE).then(cache=>cache.put(req,cacheCopy)).catch(()=>{});
    }
    return res;
  }catch(_){
    const cached=await caches.match(req);
    if(cached)return cached;
    if(fallbackNavigation){
      return (await caches.match('./index.html'))||(await caches.match('./offline.html'))||Response.error();
    }
    return Response.error();
  }
}

self.addEventListener('fetch', event => {
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);

  if(url.origin===self.location.origin){
    // Manifest must never be served from an old SW cache. InfinityFree may return
    // an HTML error page for missing static manifest files, which Chrome reports as
    // `Manifest: Line 1, column 1, Syntax error`.
    if(url.pathname.endsWith('/manifest.json') || url.pathname.endsWith('/manifest.webmanifest')){
      event.respondWith(fetch(req,{cache:'no-store'}));
      return;
    }
    // Always network-first for live app/config/assets to avoid stale InfinityFree/PWA files.
    event.respondWith(networkFirst(req,req.mode==='navigate'));
    return;
  }

  if(url.hostname==='cdn.jsdelivr.net'){
    event.respondWith((async()=>{
      try{
        const res=await fetch(req);
        if(res&&res.ok){
          const cacheCopy=res.clone();
          caches.open(RUNTIME_CACHE).then(cache=>cache.put(req,cacheCopy)).catch(()=>{});
        }
        return res;
      }catch(_){
        return (await caches.match(req))||Response.error();
      }
    })());
  }
});

function readTLTPushPayload(event){
  if(!event.data)return{};
  try{const text=event.data.text();try{return JSON.parse(text)}catch(_){return{body:text}}}catch(_){return{}}
}

self.addEventListener('push',event=>{
  const payload=readTLTPushPayload(event);
  const n=payload.notification||payload;
  const data=n.data||payload.data||{};
  const title=n.title||'To, Laper To';
  const body=n.body||'Ada update baru.';
  const tag=n.tag||data.notification_id||`tlt-${data.type||'push'}-${Date.now()}`;
  const icon=n.icon||payload.icon||'./icons/icon-192.png';
  // Android small notification icon is system-monochrome; always use our transparent branded silhouette.
  const badge='./icons/notification-monochrome-96.png';
  const image=n.image||payload.image||undefined;
  const options={
    body,icon,badge,tag,renotify:true,
    data:{url:data.url||'./',...data}
  };
  if(image)options.image=image;
  event.waitUntil(self.registration.showNotification(title,options));
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=event.notification.data?.url||'./';
  event.waitUntil((async()=>{
    const list=await clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of list){
      try{if('navigate'in client)await client.navigate(target)}catch(_){}
      if('focus'in client)return client.focus();
    }
    if(clients.openWindow)return clients.openWindow(target);
  })());
});
