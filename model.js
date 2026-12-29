export const types=['account','movement','transfer','category','budget','planned','rule','group','member','shared','contribution','cashExpense','settlement'];
const idPattern=/^[A-Za-z0-9._:-]{1,250}$/;
export function check(ok,msg='Dati non validi'){if(!ok)throw Error(msg)}
export const uuid=()=>crypto.randomUUID();
export const today=()=>new Date().toLocaleDateString('sv-SE');
export function cents(s,{signed=false,zero=false}={}){const v=String(s).trim();check((signed?/^-?\d+([.,]\d{1,2})?$/:/^\d+([.,]\d{1,2})?$/).test(v),'Importo non valido');const negative=v.startsWith('-'),[whole,frac='']=v.replace(/^-/, '').replace(',','.').split('.');const value=BigInt(whole)*100n+BigInt(frac.padEnd(2,'0'));const n=Number(negative?-value:value);check(Number.isSafeInteger(n)&&(signed?(zero||n!==0):(zero?n>=0:n>0)),'Importo non valido');return n}
export const isDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const name=s=>typeof s==='string'&&s.trim().length>0&&s.length<=500;
const note=s=>typeof s==='string'&&s.length<=4000;
const id=s=>typeof s==='string'&&idPattern.test(s);
const opt=s=>s===''||id(s);
const amount=n=>Number.isSafeInteger(n)&&n>0;
const currency=s=>typeof s==='string'&&/^[A-Z]{3}$/.test(s);
export function validate(e){
 check(e&&id(e.id)&&id(e.record)&&isDate(e.at?.slice(0,10))&&Number.isFinite(Date.parse(e.at)),'Evento non valido');
 if(!e.entity){check(/^[a-f0-9-]{36}$/i.test(e.id)&&/^[a-f0-9-]{36}$/i.test(e.record)&&['income','expense','delete'].includes(e.kind),'Evento legacy non valido');if(e.kind!=='delete')check(amount(e.cents)&&name(e.category)&&note(e.note)&&isDate(e.date));return e}
 check(types.includes(e.entity)&&['put','delete'].includes(e.op));if(e.op==='delete')return e;
 const d=e.data;check(d&&typeof d==='object'&&!Array.isArray(d));const positive=()=>amount(d.cents)&&currency(d.currency);const dated=()=>isDate(d.date);
 switch(e.entity){
 case 'account':check(name(d.name)&&currency(d.currency)&&Number.isSafeInteger(d.initial)&&typeof d.archived==='boolean');break;
 case 'category':check(name(d.name));break;
 case 'movement':check(positive()&&dated()&&['income','expense'].includes(d.kind)&&name(d.category)&&note(d.note)&&opt(d.account));break;
 case 'transfer':check(positive()&&dated()&&id(d.from)&&id(d.to)&&d.from!==d.to&&note(d.note));break;
 case 'budget':check(positive()&&name(d.category)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(d.month)&&opt(d.group));break;
 case 'planned':case 'rule':check(positive()&&dated()&&name(d.category)&&note(d.note)&&opt(d.account));if(e.entity==='rule')check(['weekly','monthly','yearly','daily'].includes(d.frequency));else check(['pending','confirmed','cancelled'].includes(d.status));break;
 case 'group':check(name(d.name)&&currency(d.currency)&&['split','cash'].includes(d.mode)&&typeof d.archived==='boolean');break;
 case 'member':check(id(d.group)&&name(d.name)&&(d.archived===undefined||typeof d.archived==='boolean'));break;
 case 'shared':check(positive()&&dated()&&id(d.group)&&id(d.payer)&&note(d.note)&&Array.isArray(d.shares)&&d.shares.length>0&&d.shares.length<=1000&&d.shares.every(s=>id(s.member)&&Number.isSafeInteger(s.cents)&&s.cents>=0)&&new Set(d.shares.map(s=>s.member)).size===d.shares.length&&d.shares.reduce((n,s)=>n+s.cents,0)===d.cents);break;
 case 'settlement':check(positive()&&dated()&&id(d.group)&&id(d.from)&&id(d.to)&&d.from!==d.to&&note(d.note));break;
 case 'contribution':case 'cashExpense':check(positive()&&dated()&&id(d.group)&&id(d.member)&&note(d.note));break;
 }return e
}
export function event(entity,data,record=uuid(),op='put'){return validate({id:uuid(),record,entity,op,at:new Date().toISOString(),...(op==='put'?{data}:{})})}
export function canonical(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}'}
export function merge(...batches){const m=new Map();for(const batch of batches)for(const e of batch){validate(e);check(!m.has(e.id)||canonical(m.get(e.id))===canonical(e),'Conflitto identificativo evento: '+e.id);m.set(e.id,e)}return [...m.values()]}
function normalize(e){if(e.entity)return e;const {kind,cents,date,category,note}=e;return {...e,entity:'movement',op:kind==='delete'?'delete':'put',data:{kind,cents,date,category,note,account:'',currency:'EUR'}}}
export function project(events){const m=new Map(),out=Object.fromEntries(types.map(t=>[t,[]]));for(const e of merge(events).map(normalize).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||(a.id<b.id?-1:a.id>b.id?1:0)))m.set(e.entity+':'+e.record,e);for(const e of m.values())if(e.op==='put')out[e.entity].push({...e.data,id:e.record});const confirmed=new Set(out.movement.filter(x=>x.id.startsWith('confirmed:')).map(x=>x.id.slice(10)));for(const p of out.planned)if(confirmed.has(p.id))p.status='confirmed';return out}
export function accounts(p){return p.account.map(a=>({...a,balance:a.initial+p.movement.filter(m=>m.account===a.id&&m.currency===a.currency).reduce((n,m)=>n+(m.kind==='income'?m.cents:-m.cents),0)+p.transfer.filter(t=>t.currency===a.currency).reduce((n,t)=>n+(t.to===a.id?t.cents:0)-(t.from===a.id?t.cents:0),0)}))}
export function stats(p,month,curr){const mov=p.movement.filter(m=>m.date.startsWith(month)&&m.currency===curr),cats=new Map();let income=0,expense=0;for(const m of mov){if(m.kind==='income')income+=m.cents;else{expense+=m.cents;cats.set(m.category,(cats.get(m.category)||0)+m.cents)}}return {income,expense,categories:[...cats].sort((a,b)=>b[1]-a[1])}}
export function budgetSpent(p,b){if(b.group)return [...p.shared,...p.cashExpense].filter(m=>m.group===b.group&&m.date.startsWith(b.month)&&m.currency===b.currency&&(b.category==='*'||m.category===b.category)).reduce((n,m)=>n+m.cents,0);return p.movement.filter(m=>m.kind==='expense'&&m.date.startsWith(b.month)&&m.currency===b.currency&&(b.category==='*'||m.category===b.category)).reduce((n,m)=>n+m.cents,0)}
export function occurrenceDates(start,frequency,until,limit=500,skip=new Set()){check(isDate(start)&&isDate(until));const dates=[],origin=new Date(start);for(let i=0;i<200000&&dates.length<limit;i++){let d=new Date(origin);if(frequency==='weekly'||frequency==='daily')d.setUTCDate(d.getUTCDate()+i*(frequency==='weekly'?7:1));else{const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+i*(frequency==='yearly'?12:1));const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last))}const s=d.toISOString().slice(0,10);if(s>until)break;if(!skip.has(s))dates.push(s)}return dates}
export function split(total,ids,mode='equal',values=[]){check(amount(total)&&ids.length&&new Set(ids).size===ids.length);let weights=mode==='equal'?ids.map(()=>1):values;check(weights.length===ids.length&&weights.every(n=>Number.isSafeInteger(n)&&n>=0));const sum=weights.reduce((a,b)=>a+b,0);if(mode==='fixed'){check(sum===total,'Le quote devono sommare il totale');return ids.map((member,i)=>({member,cents:weights[i]}))}check(sum>0&&(mode==='equal'||mode==='percentage'&&sum===10000),'Percentuali: totale 100%');const denom=BigInt(sum),parts=weights.map((w,i)=>{const a=BigInt(total)*BigInt(w);return {member:ids[i],cents:Number(a/denom),rem:a%denom,i}});let left=total-parts.reduce((n,p)=>n+p.cents,0);for(const p of [...parts].sort((a,b)=>a.rem>b.rem?-1:a.rem<b.rem?1:a.i-b.i)){if(left>0){p.cents++;left--}}return parts.map(({member,cents})=>({member,cents}))}
export function groupBalances(p,g){const b=new Map(p.member.filter(m=>m.group===g).map(m=>[m.id,0]));const add=(id,n)=>b.set(id,(b.get(id)||0)+n);for(const e of p.shared.filter(e=>e.group===g)){add(e.payer,e.cents);for(const s of e.shares)add(s.member,-s.cents)}for(const e of p.settlement.filter(e=>e.group===g)){add(e.from,e.cents);add(e.to,-e.cents)}return b}
export function settlements(b){const debt=[],credit=[],out=[];for(const [id,n] of b){if(n<0)debt.push({id,n:-n});if(n>0)credit.push({id,n})}for(let i=0,j=0;i<debt.length&&j<credit.length;){const a=debt[i],b=credit[j],cents=Math.min(a.n,b.n);out.push({from:a.id,to:b.id,cents});a.n-=cents;b.n-=cents;if(!a.n)i++;if(!b.n)j++}return out}
export function cashBalance(p,g){return p.contribution.filter(x=>x.group===g).reduce((n,x)=>n+x.cents,0)-p.cashExpense.filter(x=>x.group===g).reduce((n,x)=>n+x.cents,0)}
