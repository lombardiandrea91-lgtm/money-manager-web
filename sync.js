import{merge,canonical,check}from './model.js';
import{eventCipher}from './crypto.js';
const states=new WeakMap();
const pattern=/^([A-Za-z0-9._:-]{1,250})\.mm-event$/;
function result(r){if(r.status===401)throw Error('Autorizzazione cloud scaduta o non valida (401): riconnetti');if(r.status===403)throw Error('Accesso cloud negato (403): verifica permessi e quota');if(!r.ok)throw Error('Cloud HTTP '+r.status);return r}
export function clearSync(provider){states.delete(provider)}
export function webdav(url,user,token){
 const base=new URL(url);check(base.protocol==='https:'&&!base.username&&!base.password&&!base.search&&!base.hash,'URL WebDAV HTTPS obbligatorio');if(!base.pathname.endsWith('/'))base.pathname+='/';
 check(user&&!user.includes(':')&&token,'Credenziali WebDAV non valide');const auth='Basic '+btoa(String.fromCharCode(...new TextEncoder().encode(user+':'+token)));
 const req=(u,o={})=>fetch(u,{...o,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(30000),headers:{Authorization:auth,...o.headers}});
 const path=name=>new URL(encodeURIComponent(name),base);
 return {async list(){const r=await req(base,{method:'PROPFIND',headers:{Depth:'1'}});check(r.status===207,'WebDAV HTTP '+r.status);const doc=new DOMParser().parseFromString(await r.text(),'application/xml');check(!doc.querySelector('parsererror'),'XML WebDAV non valido');const out=[];for(const response of doc.getElementsByTagNameNS('DAV:','response')){const href=response.getElementsByTagNameNS('DAV:','href')[0];if(!href)continue;const version=response.getElementsByTagNameNS('DAV:','getetag')[0]?.textContent||'';const u=new URL(href.textContent,base);if(u.origin!==base.origin||!u.pathname.startsWith(base.pathname))continue;const name=decodeURIComponent(u.pathname.slice(base.pathname.length));if(pattern.test(name))out.push({name,id:name,version})}return out},
 async get(f){return (await result(await req(path(f.name)))).text()},
 async put(name,body){const r=await req(path(name),{method:'PUT',headers:{'Content-Type':'application/json','If-None-Match':'*'},body});if(r.status===412)return false;result(r);return true}}
}
export async function driveToken(clientId){
 check(/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(clientId),'Client ID OAuth non valido');
 if(!globalThis.google?.accounts?.oauth2){await new Promise((ok,no)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.onload=ok;s.onerror=()=>no(Error('Google Identity non disponibile'));document.head.append(s)})}
 return new Promise((ok,no)=>{const c=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/drive.appdata',include_granted_scopes:false,callback:r=>r.error?no(Error(r.error)):ok(r.access_token),error_callback:e=>no(Error(e.type||'Autorizzazione annullata'))});c.requestAccessToken({prompt:'select_account'})})
}
export function drive(token){
 const api='https://www.googleapis.com/drive/v3/files';
 const req=(u,o={})=>fetch(u,{...o,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+token,...o.headers}});
 return {async list(){const out=[];let pageToken='';do{const q=new URLSearchParams({spaces:'appDataFolder',fields:'nextPageToken,files(id,name,md5Checksum)',pageSize:'1000',q:"trashed = false"});if(pageToken)q.set('pageToken',pageToken);const r=await result(await req(api+'?'+q));const j=await r.json();out.push(...(j.files||[]).filter(f=>pattern.test(f.name)).map(f=>({...f,version:f.md5Checksum||''})));pageToken=j.nextPageToken}while(pageToken);return out},
 async get(f){return (await result(await req(api+'/'+encodeURIComponent(f.id)+'?alt=media'))).text()},
 async put(name,body){const boundary='mm_'+crypto.randomUUID();const data='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify({name,parents:['appDataFolder'],mimeType:'application/json'})+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+body+'\r\n--'+boundary+'--\r\n';result(await req('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body:data}));return true}}
}
export async function synchronize(provider,secret,vault,active=()=>true){
 check(secret.length>=12,'Passphrase sincronizzazione di almeno 12 caratteri');
 let state=states.get(provider);if(!state||state.secret!==secret){state={secret,cipher:eventCipher(secret),cache:new Map()};states.set(provider,state)}
 const files=await provider.list(),remote=[],seen=new Set(),nextCache=new Map();check(files.length<=100000,'Troppi eventi remoti');
 for(const f of files){check(active(),'Disconnesso');const m=pattern.exec(f.name);if(!m)continue;const cached=state.cache.get(f.id);const e=f.version&&cached?.version===f.version&&cached.name===f.name?cached.event:await state.cipher.open(await provider.get(f));check(e.id===m[1],'Nome file incoerente');remote.push(e);seen.add(e.id);if(f.version)nextCache.set(f.id,{version:f.version,name:f.name,event:e})}
 check(active(),'Disconnesso');merge(vault.events,remote);await vault.append(remote);state.cache=nextCache;
 let uploaded=0;for(const e of [...vault.events]){check(active(),'Disconnesso');if(seen.has(e.id))continue;const name=e.id+'.mm-event',body=await state.cipher.seal(e);check(active(),'Disconnesso');if(await provider.put(name,body)===false){const concurrent=await state.cipher.open(await provider.get({name,id:name}));check(canonical(e)===canonical(concurrent),'Conflitto remoto')}uploaded++}
 return {downloaded:remote.length,uploaded}
}
