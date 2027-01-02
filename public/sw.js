// Only public game files. Never intercept Firebase, sign-in redirects, or analytics.
const cacheName='duality-shell-52'
const files=['app.js','tutorial.js','playback.js','community.js','game.js','spark.js','solo.js','bots.js','portraits.js','analytics.js','style.css','favicon.svg','landing.webp','scoring.webp','language.js','phrases.js']
const assets=new Set(files.map(file=>'/'+file+'?v=52'))
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(['/',...assets])))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const name of await caches.keys()) {
      if (name.startsWith('duality-shell-') && name!==cacheName) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const request=event.request
  const url=new URL(request.url)
  if (request.method!=='GET' || url.origin!==self.location.origin) return
  // Online navigation always checks Hosting for newer releases.
  if (request.mode==='navigate' && ['/', '/index.html'].includes(url.pathname)) {
    event.respondWith(fetch(request).catch(()=>caches.match('/',{cacheName})))
  } else if (assets.has(url.pathname+url.search)) {
    event.respondWith(caches.match(request,{cacheName}).then(hit=>hit || fetch(request)))
  }
})
