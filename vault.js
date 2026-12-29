import{merge,check}from './model.js';
import{derive,random,b64,un64,encrypt,decrypt}from './crypto.js';
const context='mm-local-vault-v1';
function database(){return new Promise((ok,no)=>{const r=indexedDB.open('money-manager',2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('events'))r.result.createObjectStore('events',{keyPath:'id'});if(!r.result.objectStoreNames.contains('vault'))r.result.createObjectStore('vault')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);r.onblocked=()=>no(Error('Chiudi le altre schede Money Manager'))})}
const get=(db,store,key)=>new Promise((ok,no)=>{const r=db.transaction(store).objectStore(store).get(key);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const all=(db,store)=>new Promise((ok,no)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
function write(db,expected,box,eraseLegacy=false){return new Promise((ok,no)=>{const tx=db.transaction(['vault','events'],'readwrite'),s=tx.objectStore('vault'),r=s.get('main');let conflict=false;r.onsuccess=()=>{if((r.result?.revision??0)!==expected){conflict=true;tx.abort();return}s.put(box,'main');if(eraseLegacy)tx.objectStore('events').clear()};tx.oncomplete=ok;tx.onabort=tx.onerror=()=>no(Error(conflict?'Archivio modificato da un’altra scheda: sblocca di nuovo':'Scrittura archivio fallita'))})}
export class Vault{
 constructor(db,key,box,events){this.db=db;this.key=key;this.box=box;this.events=events;this.queue=Promise.resolve();this.closed=false}
 static async unlock(secret){check(secret.length>=12,'Passphrase locale di almeno 12 caratteri');const db=await database();try{let box=await get(db,'vault','main');if(box){const key=await derive(secret,un64(box.salt));return new Vault(db,key,box,merge(await decrypt(box,key,context)))}const salt=random(16),key=await derive(secret,salt),events=merge(await all(db,'events'));box={salt:b64(salt),revision:1,...await encrypt(events,key,context)};await write(db,0,box,true);return new Vault(db,key,box,events)}catch(e){db.close();throw e}}
 append(events){const work=this.queue.then(async()=>{check(!this.closed,'Archivio bloccato');const next=merge(this.events,events);if(next.length===this.events.length)return;const box={salt:this.box.salt,revision:this.box.revision+1,...await encrypt(next,this.key,context)};await write(this.db,this.box.revision,box);this.events=next;this.box=box});this.queue=work.catch(()=>{});return work}
 async close(){this.closed=true;await this.queue;this.db.close();this.events=[];this.key=null}
}
