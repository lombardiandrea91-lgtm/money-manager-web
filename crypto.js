import{validate,merge,check}from './model.js';
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
export const bytes=s=>enc.encode(s);
export const text=b=>dec.decode(b);
export function b64(b){let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)}
export const un64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
export async function derive(secret,salt,iterations=600000){check(typeof secret==='string'&&secret.length>0,'Password mancante');return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations,hash:'SHA-256'},await crypto.subtle.importKey('raw',bytes(secret),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
export const random=n=>crypto.getRandomValues(new Uint8Array(n));
export async function encrypt(value,key,context){const iv=random(12);return {iv:b64(iv),data:b64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(context)},key,bytes(JSON.stringify(value)))))}}
export async function decrypt(box,key,context){const iv=un64(box.iv);check(iv.length===12&&typeof box.data==='string'&&box.data.length<=150000000,'Archivio non valido');return JSON.parse(text(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:bytes(context)},key,un64(box.data))))}
export async function seal(e,secret){validate(e);const salt=random(16);return JSON.stringify({v:1,salt:b64(salt),...await encrypt(e,await derive(secret,salt),'mm-event-v1')})}
export async function open(raw,secret){check(raw.length<=1000000);const x=JSON.parse(raw);check([1,2].includes(x.v)&&un64(x.salt).length===16);return validate(await decrypt(x,await derive(secret,un64(x.salt)),'mm-event-v'+x.v))}
export async function backup(events,secret){check(secret.length>=12,'Passphrase di almeno 12 caratteri');const salt=random(16);return JSON.stringify({format:'mm-web-backup',v:1,salt:b64(salt),...await encrypt(merge(events),await derive(secret,salt),'mm-web-backup-v1')})}
export async function restore(raw,secret){check(raw.length<=150000000);const x=JSON.parse(raw);check(x.format==='mm-web-backup'&&x.v===1&&un64(x.salt).length===16,'Backup web non valido');return merge(await decrypt(x,await derive(secret,un64(x.salt)),'mm-web-backup-v1'))}

/** A session writes under a fresh random salt and key, with a new random nonce per event.
 * The derived key may be reused for this salt only; legacy v1 remains readable. */
export function eventCipher(secret){
 check(secret.length>=12,'Passphrase sincronizzazione di almeno 12 caratteri');
 const salt=random(16),encoded=b64(salt),keys=new Map();
 function getKey(s){let k=keys.get(s);if(!k){const raw=un64(s);check(raw.length===16);k=derive(secret,raw);if(keys.size>=128)keys.delete(keys.keys().next().value);keys.set(s,k)}return k}
 return {async seal(e){validate(e);return JSON.stringify({v:2,salt:encoded,...await encrypt(e,await getKey(encoded),'mm-event-v2')})},
 async open(raw){check(raw.length<=1000000);const x=JSON.parse(raw);check([1,2].includes(x.v)&&un64(x.salt).length===16);const key=x.v===1?await derive(secret,un64(x.salt)):await getKey(x.salt);return validate(await decrypt(x,key,'mm-event-v'+x.v))}}
}
