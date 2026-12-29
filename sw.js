const scope=new URL(self.registration.scope);
const prefix='mm-web-'+encodeURIComponent(scope.pathname)+'-';
const cache=prefix+'source-v13';
const assets=['./','./index.html','./style.css','./app.js','./config.js','./group-share.js','./collab.js','./collab-sync.js','./native-peer.js','./model.js','./crypto.js','./vault.js','./sync.js','./android.js','./csv.js','./bank.js','./xlsx.js','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cache).then(c=>c.addAll(assets.map(path=>new URL(path,scope).href)))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cache).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname)||u.pathname.startsWith('/__mmpeer/'))return;
 if(e.request.mode==='navigate'){e.respondWith(caches.open(cache).then(c=>c.match(new URL('index.html',scope).href)).then(r=>r||fetch(e.request)));return}
 e.respondWith(caches.open(cache).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)))
});
