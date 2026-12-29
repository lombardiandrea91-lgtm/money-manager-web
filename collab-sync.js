import{check,canonical}from './model.js';
import{verifyState,acceptState,roleOf,verifyProposal,sealPackage,openPackage}from './collab.js';
const prefix=id=>'mmc-'+id+'-';
const stateName=s=>prefix(s.body.workspaceId)+'s-'+s.body.revision+'.mm-event';
const proposalName=p=>prefix(p.body.workspaceId)+'p-'+p.body.proposalId+'.mm-event';
const same=(a,b)=>a.kind===b.kind&&a.signer===b.signer&&canonical(a.body)===canonical(b.body);
export async function syncWorkspace(provider,secret,state,identity,outbox=[],active=()=>true){
 check(secret.length>=16,'Passphrase del gruppo troppo corta');await verifyState(state);
 const ensure=()=>check(active(),'Collaborazione disconnessa'),id=state.body.workspaceId,head=prefix(id);
 ensure();const all=await provider.list();check(all.length<=100000,'Cartella troppo grande');const files=all.filter(f=>f.name.startsWith(head));check(files.length<=20000,'Troppi file nel gruppo');
 const named=new Map();for(const f of files){check(!named.has(f.name),'File gruppo duplicato');named.set(f.name,f)}
 const revisions=files.map(f=>({f,m:/^s-(0|[1-9]\d*)\.mm-event$/.exec(f.name.slice(head.length))})).filter(x=>x.m).map(x=>({f:x.f,n:Number(x.m[1])}));check(revisions.every(x=>Number.isSafeInteger(x.n)),'Revisione non valida');revisions.sort((a,b)=>b.n-a.n);
 async function load(f){ensure();const raw=await provider.get(f);ensure();return openPackage(raw,secret)}
 async function publish(doc,name,verify){ensure();const existing=named.get(name);if(existing){const remote=await load(existing);await verify(remote);check(same(doc,remote),'Conflitto documento firmato');return}const body=await sealPackage(doc,secret);ensure();if(await provider.put(name,body)===false){const remote=await load({name,id:name});await verify(remote);check(same(doc,remote),'Conflitto scrittura concorrente')}}
 if(revisions.length&&revisions[0].n>=state.body.revision){const remote=await load(revisions[0].f);check(remote.body?.revision===revisions[0].n,'Nome revisione incoerente');state=await acceptState(state,remote)}
 let role=roleOf(state,identity);
 if(role==='owner'){await publish(state,stateName(state),async d=>{await verifyState(d);await acceptState(state,d)})}
 const pending=[],inbox=[];let invalid=0;
 for(const p of outbox){if(p.body?.workspaceId!==id){pending.push(p);continue}if(state.body.processed.includes(p.body.proposalId)||!['owner','member'].includes(role))continue;ensure();try{await verifyProposal(state,p)}catch{invalid++;continue}await publish(p,proposalName(p),d=>verifyProposal(state,d));pending.push(p)}
 if(role==='owner'){const proposals=files.filter(f=>/^p-[0-9a-f-]{36}\.mm-event$/.test(f.name.slice(head.length)));for(const f of proposals){ensure();const pid=f.name.slice(head.length+2,-9);if(state.body.processed.includes(pid))continue;try{const doc=await load(f);check(proposalName(doc)===f.name,'Nome proposta incoerente');await verifyProposal(state,doc);inbox.push(doc)}catch(e){ensure();invalid++}}}
 return{state,outbox:pending,inbox,invalid,role}
}
