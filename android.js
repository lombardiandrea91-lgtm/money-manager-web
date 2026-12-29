import{check,merge,validate}from './model.js';
import{bytes,text,un64,derive}from './crypto.js';
class Reader{constructor(b){this.b=b;this.v=new DataView(b.buffer,b.byteOffset,b.byteLength);this.i=0}take(n){check(Number.isSafeInteger(n)&&n>=0&&this.i+n<=this.b.length,'Backup Android troncato');const v=this.b.subarray(this.i,this.i+n);this.i+=n;return v}int(){const p=this.i;this.take(4);return this.v.getInt32(p)}long(){const p=this.i;this.take(8);const n=Number(this.v.getBigInt64(p));check(Number.isSafeInteger(n));return n}blob(max=10000000){const n=this.int();check(n>=0&&n<=max,'Campo Android troppo grande');return this.take(n)}str(){return text(this.blob(10000))}utf(){const p=this.i;this.take(2);return text(this.take(this.v.getUint16(p)))}done(){check(this.i===this.b.length,'Dati Android inattesi')}}
export function fields(s){const a=[];let f='',esc=false;for(const c of s){if(esc){f+=c;esc=false}else if(c==='\\')esc=true;else if(c==='|'){a.push(f);f=''}else f+=c}check(!esc);return [...a,f]}
const epoch=(n,fallback)=>n==null||n===''?fallback:new Date(Number(n)*86400000).toISOString().slice(0,10);
const ref=b=>{const r=new Reader(b),s=r.utf();r.done();return s};
const decodeUrl=s=>un64(s.replace(/-/g,'+').replace(/_/g,'/'));
const namespace=(...v)=>v.join(':');
const movement=f=>({kind:f[1].toLowerCase(),cents:Number(f[2]),currency:f[3],category:f[4],note:f[5],date:epoch(f[6]),account:f[7]||''});
const planned=f=>({note:f[1],cents:Number(f[2]),currency:f[3],category:f[4],account:f[5]||'',date:f[6],status:f[7]==='PLANNED'?'pending':f[7].toLowerCase()});
const rule=f=>({note:f[1],cents:Number(f[2]),currency:f[3],category:f[4],account:f[5]||'',frequency:f[6].toLowerCase(),date:f[7]});
const member=(g,u)=>namespace(g,u);
function sharedData(a,date){return{group:a[1],payer:member(a[1],a[2]),note:a[3],cents:Number(a[4]),currency:a[5],shares:a[6].split(';').filter(Boolean).map(s=>{const v=s.split(',');check(v[2]===a[5]);return{member:member(a[1],v[0]),cents:Number(v[1])}}),date:epoch(a[7],date),category:a[8]||''}}
export async function importAndroid(buffer,password){
 const raw=new Uint8Array(buffer);check(raw.length<=51000000,'Backup troppo grande');const r=new Reader(raw);check(text(r.take(3))==='MMB','Formato MMB non valido');const version=r.int();check([1,2].includes(version),'Versione MMB non supportata');const salt=r.blob(16),nonce=r.blob(12),cipher=r.blob(50000000);r.done();check(salt.length===16&&nonce.length===12);
 const clear=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:nonce},await derive(password,salt,120000),cipher));const p=new Reader(clear);const owner=p.str();p.str();const display=p.str();p.blob(4096);if(version===2)p.blob(4096);const n=p.int();check(n>=0&&n<=100000);const out=[],unsupported=new Map(),groups=new Map(),accounts=new Map(),members=new Map();
 for(let i=0;i<n;i++){const eid=p.str(),author=p.str();p.str();const group=p.str(),type=p.str(),payload=p.blob(),at=new Date(p.long()).toISOString();p.blob(4096);const schema=p.int();const date=at.slice(0,10);
 const put=(entity,record,data,suffix='',op='put')=>out.push(validate({id:'android:'+eid+suffix,entity,record,at,op,...(op==='put'?{data}:{})}));
 const del=(entity,record,suffix='')=>put(entity,record,null,suffix,'delete');
 if(schema!==1){unsupported.set(type+' schema '+schema,(unsupported.get(type+' schema '+schema)||0)+1);continue}
 const f=()=>fields(text(payload));
 switch(type){
 case 'INCOME_CREATED':case 'EXPENSE_CREATED':put('movement',eid,movement(f()));break;
 case 'TRANSACTION_UPDATED':{const q=new Reader(payload),target=q.utf(),body=q.blob();q.done();put('movement',target,movement(fields(text(body))));break}
 case 'TRANSACTION_DELETED':del('movement',ref(payload));break;
 case 'ACCOUNT_CREATED':{const a=f(),d={name:a[2],currency:a[4],initial:Number(a[5]),archived:a[6]==='ARCHIVED'};accounts.set(a[0],d);put('account',a[0],d);break}
 case 'ACCOUNT_ARCHIVED':{const id=ref(payload),d=accounts.get(id);check(d,'Conto Android mancante');put('account',id,{...d,archived:true});break}
 case 'TRANSFER_CREATED':{const a=f();put('transfer',a[0],{from:a[1],to:a[2],cents:Number(a[3]),currency:a[4],date:epoch(a[6],date),note:''});break}
 case 'CATEGORY_CREATED':{const a=f();put('category',a[0],{name:a[2]});break}
 case 'CATEGORY_DELETED':del('category',ref(payload));break;
 case 'BUDGET_CREATED':case 'BUDGET_UPDATED':{const a=f();put('budget',a[0],{category:a[2],month:a[3],cents:Number(a[4]),currency:a[5],group:a[6]||''});break}
 case 'PLANNED_EXPENSE_CREATED':case 'PLANNED_EXPENSE_CANCELLED':case 'PLANNED_EXPENSE_CONFIRMED':{const a=f(),d=planned(a);put('planned',a[0],d);if(type==='PLANNED_EXPENSE_CONFIRMED')put('movement',eid,{kind:'expense',cents:d.cents,currency:d.currency,category:d.category,note:d.note,date:d.date,account:d.account},':movement');break}
 case 'RECURRING_RULE_CREATED':{const a=f();put('rule',a[0],rule(a));break}
 case 'RECURRING_RULE_CANCELLED':del('rule',f()[0]);break;
 case 'TRANSACTION_SCHEDULED':{const a=f(),target=text(decodeUrl(a[0])),nested=fields(text(decodeUrl(a[2])));del('movement',target);if(a[1]==='planned')put('planned',nested[0],planned(nested),':schedule');else if(a[1]==='recurring')put('rule',nested[0],rule(nested),':schedule');else throw Error('Pianificazione Android non supportata');break}
 case 'GROUP_CREATED':{const a=f(),d={name:a[2],mode:a[3]==='COMMON_CASH'?'cash':'split',currency:a[4],archived:false};groups.set(a[0],d);put('group',a[0],d);const mid=member(a[0],a[1]),md={group:a[0],name:a[1]===owner&&display?display:a[1]};members.set(mid,md);put('member',mid,md,':owner');break}
 case 'GROUP_ARCHIVED':case 'GROUP_UNARCHIVED':{const id=ref(payload),d=groups.get(id);check(d,'Gruppo Android mancante');put('group',id,{...d,archived:type==='GROUP_ARCHIVED'});break}
 case 'MEMBER_ADDED':{const a=f(),id=member(a[0],a[1]),d={group:a[0],name:a[2]};members.set(id,d);put('member',id,d);break}
 case 'MEMBER_REMOVED':{const a=f(),id=member(a[0],a[1]);if(a[3]==='true'){const d=members.get(id);check(d,'Partecipante Android mancante');const updated={...d,archived:true};members.set(id,updated);put('member',id,updated)}else{for(const encoded of a[2].split(';').filter(Boolean)){const v=fields(text(decodeUrl(encoded)));put('shared',v[0],sharedData(v,date),':expense:'+v[0])}members.delete(id);del('member',id)}break}
 case 'SHARED_EXPENSE_CREATED':case 'SHARED_EXPENSE_UPDATED':{const a=f();put('shared',a[0],sharedData(a,date));break}
 case 'SHARED_EXPENSE_DELETED':del('shared',ref(payload));break;
 case 'SETTLEMENT_CREATED':{const a=f();put('settlement',a[0],{group:a[1],from:member(a[1],a[2]),to:member(a[1],a[3]),cents:Number(a[4]),currency:a[5],date:epoch(a[7],date),note:a[8]||''});break}
 case 'CONTRIBUTION_CREATED':case 'CONTRIBUTION_UPDATED':{const a=f();put('contribution',a[0],{group:a[1],member:member(a[1],a[2]),cents:Number(a[3]),currency:a[4],date:epoch(a[5],date),category:a[6]||'',note:a[7]||''});break}
 case 'COMMON_CASH_EXPENSE_CREATED':case 'COMMON_CASH_EXPENSE_UPDATED':{const a=f();put('cashExpense',a[0],{group:a[1],member:member(a[1],a[2]),note:a[3],cents:Number(a[4]),currency:a[5],date:epoch(a[6],date),category:a[7]||''});break}
 case 'CONTRIBUTION_DELETED':del('contribution',f()[0]);break;
 case 'COMMON_CASH_EXPENSE_DELETED':del('cashExpense',f()[0]);break;
 default:unsupported.set(type,(unsupported.get(type)||0)+1)
 }}p.done();return {events:merge(out),unsupported:[...unsupported],sourceEvents:n,version}
}
