import test from 'node:test';import assert from 'node:assert/strict';
import{event,split}from '../model.js';import{snapshot}from '../group-share.js';
import{createIdentity,makeJoin,createWorkspace,authorizeJoin,acceptInvite,makeProposal,approveProposal,changeRole,roleOf}from '../collab.js';import{syncWorkspace}from '../collab-sync.js';
class Cloud{constructor(){this.files=new Map()}async list(){return [...this.files.keys()].map(name=>({name,id:name}))}async get(f){return this.files.get(f.name)}async put(name,body){if(this.files.has(name))return false;this.files.set(name,body);return true}}
const secret='shared group test secret 2026';
test('automatic group state and proposal convergence; offline outbox, replay, revocation',async()=>{
 const events=[event('group',{name:'G',currency:'EUR',mode:'split',archived:false},'g'),event('member',{group:'g',name:'A'},'a'),event('member',{group:'g',name:'B'},'b')],owner=await createIdentity(),member=await createIdentity(),cloud=new Cloud();
 const zero=await createWorkspace(snapshot(events,'g'),owner,'a'),join=await makeJoin(member,'B'),inv=await authorizeJoin(zero,owner,join,'member','b',member.id);let admin=inv.state,remote=await acceptInvite(inv.invite,member,[join],owner.id);
 await syncWorkspace(cloud,secret,admin,owner);
 const p=await makeProposal(remote,member,{entity:'shared',data:{group:'g',payer:'b',currency:'EUR',cents:100,date:'2025-01-01',note:'PRIVATE_GROUP',shares:split(100,['a','b'])}});
 let m=await syncWorkspace(cloud,secret,remote,member,[p]);assert.equal(m.outbox.length,1);assert.equal(cloud.files.size,2);
 let a=await syncWorkspace(cloud,secret,admin,owner);assert.equal(a.inbox.length,1);admin=await approveProposal(a.state,owner,a.inbox[0]);await syncWorkspace(cloud,secret,admin,owner);
 m=await syncWorkspace(cloud,secret,remote,member,[p]);assert.equal(m.state.body.revision,2);assert.equal(m.outbox.length,0);a=await syncWorkspace(cloud,secret,admin,owner);assert.equal(a.inbox.length,0);
 assert.ok([...cloud.files.values()].every(s=>!s.includes('PRIVATE_GROUP')));
 const p2=await makeProposal(m.state,member,{...p.body.operation,data:{...p.body.operation.data,note:'new'}});
 admin=await changeRole(admin,owner,member.id,'revoked');await syncWorkspace(cloud,secret,admin,owner);
 const n=cloud.files.size;m=await syncWorkspace(cloud,secret,m.state,member,[p2]);assert.equal(m.role,'revoked');assert.equal(m.outbox.length,0);assert.equal(cloud.files.size,n);
 await assert.rejects(syncWorkspace(cloud,'incorrect passphrase 2026',remote,member));
});
