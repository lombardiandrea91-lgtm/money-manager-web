import{merge,check}from './model.js';
import{backup,random,b64}from './crypto.js';
import{importAndroid}from './android.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function outgoingMovements(events){
 const records=new Map();for(const e of merge(events)){if((e.entity||'movement')!=='movement')continue;const a=records.get(e.record)||[];a.push(e);records.set(e.record,a)}
 return [...records.values()].filter(a=>a.length===1).map(a=>a[0]).filter(e=>e.entity==='movement'&&e.op==='put'&&uuid.test(e.record)&&!e.id.startsWith('android:')&&e.data.account==='');
}
export function localBridge(loc=globalThis.location){return !!loc&&loc.protocol==='http:'&&loc.hostname==='127.0.0.1'&&loc.pathname==='/'}
export async function connectNative(loc=globalThis.location,fetcher=fetch){
 check(localBridge(loc),'Apri la PWA dal bridge locale http://127.0.0.1:8765/');
 const r=await fetcher('/__mmpeer/status',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});check(r.ok,'Bridge non disponibile');const j=await r.json();check(j.protocol==='mm-native-bridge-v1'&&typeof j.token==='string'&&j.token.length>=32&&typeof j.allowPush==='boolean','Risposta bridge non valida');return j
}
export async function syncNative(client,events,push=false,active=()=>true,fetcher=fetch){
 check(!push||client.allowPush,'Invio non abilitato sul bridge');const secret=b64(random(32)),rows=push?outgoingMovements(events):[];check(rows.length<=10000,'Troppi movimenti per un singolo invio');const outgoing=rows.length?await backup(rows,secret):null;
 check(active(),'Bridge disconnesso');
 const r=await fetcher('/__mmpeer/sync',{method:'POST',headers:{'Content-Type':'application/json','X-MM-Peer-Token':client.token},body:JSON.stringify({secret,outgoing}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(60000)});
 if(!r.ok)throw Error('Bridge HTTP '+r.status+': '+(await r.text()).slice(0,300));check(active(),'Bridge disconnesso');const data=await r.arrayBuffer();check(data.byteLength<=51000000,'Risposta bridge troppo grande');const result=await importAndroid(data,secret);check(active(),'Bridge disconnesso');return {...result,submitted:rows.length}
}
