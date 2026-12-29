const prefix='bodu-reader:'+self.registration.scope+':'
const cacheName=prefix+'2.2.0'
const files=['./','index.html','style.css','app.js','turn.js','backup.js','importer.js','import-worker.js','core.js','samples.js','db.js','storage.js','search.js','epub.js','vendor/fflate.js','vendor/fflate.LICENSE.html','river.svg','dawn.svg','dusk.svg','pine.svg','bridge.svg','cloud.svg','reeds.svg','icon.svg','apple.png','icon192.png','icon512.png','app.webmanifest']
const paths=files.map(path=>new URL(path,self.registration.scope).href)
async function fill(cache,urls){
  const responses=await Promise.all(urls.map(async url=>{
    const r=await fetch(url,{cache:'reload'})
    const type=(r.headers.get('content-type')||'').toLowerCase()
    // Static hosts can answer a missing module with the site's HTML and status 200.
    const badType=url.endsWith('.js')?!/javascript|ecmascript/.test(type):
      url.endsWith('.css')?!type.includes('text/css'):
      /\.(png|svg)$/.test(url)?!type.startsWith('image/'):
      url.endsWith('/')||url.endsWith('.html')?!type.includes('text/html'):type.includes('text/html')
    if(!r.ok||badType||!r.url.startsWith(self.registration.scope))throw Error('应用资源不完整')
    // Consume each response now. Uncached responses can otherwise hold
    // all available connections until the entire batch finishes fetching.
    const copy=r.clone()
    const content=await r.arrayBuffer()
    if(url===paths[0]||url===paths[1]){
      const markup=new TextDecoder().decode(content)
      if(!markup.includes('id="shelf"')||!markup.includes('id="readingProgress"')||!markup.includes('id="turnLayer"'))throw Error('应用入口不完整，请联网重试')
    }
    return copy
  }))
  await Promise.all(responses.map((r,i)=>cache.put(urls[i],r)))
}
async function verify(repair){
  const cache=await caches.open(cacheName)
  const keys=new Set((await cache.keys()).map(r=>r.url))
  const missing=paths.filter(url=>!keys.has(url))
  if(!missing.length)return true
  if(!repair)return false
  await fill(cache,missing)
  return true
}
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>fill(cache,paths)))
})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('message',e=>{
  if(e.data==='activate')e.waitUntil(self.skipWaiting())
  if(e.data?.type==='verify'&&e.ports[0]){
    const port=e.ports[0]
    e.waitUntil(verify(e.data.repair).catch(()=>false).then(complete=>port.postMessage({complete})))
  }
})
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url)
  if(req.method!=='GET'||!url.href.startsWith(self.registration.scope))return
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName)
    const hit=await cache.match(req,{ignoreSearch:true})
    return hit||fetch(req)
  })())
})
