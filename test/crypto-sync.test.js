import test from 'node:test';
import assert from 'node:assert/strict';
import{event,merge}from '../model.js';
import{backup,restore,seal,open}from '../crypto.js';
import{synchronize}from '../sync.js';
const secret='test passphrase not real 2026';
const a=event('movement',{kind:'income',cents:100,currency:'EUR',date:'2025-01-01',category:'Stipendio',note:'test note',account:''});
test('encrypted backup roundtrip, wrong password and tamper',async()=>{const raw=await backup([a],secret);assert.ok(!raw.includes('Stipendio'));assert.deepEqual(await restore(raw,secret),[a]);await assert.rejects(restore(raw,'different passphrase'));const x=JSON.parse(raw);x.data=(x.data[0]==='A'?'B':'A')+x.data.slice(1);await assert.rejects(restore(JSON.stringify(x),secret))});
test('cloud event randomized encryption and authentication',async()=>{const x=await seal(a,secret),y=await seal(a,secret);assert.notEqual(x,y);assert.deepEqual(await open(x,secret),a);await assert.rejects(open(x,'different passphrase'))});
class MockCloud{constructor(){this.files=new Map()}async list(){return [...this.files.keys()].map(name=>({name,id:name}))}async get(f){return this.files.get(f.name)}async put(name,body){if(this.files.has(name))return false;this.files.set(name,body);return true}}
const local=events=>({events,async append(b){this.events=merge(this.events,b)}});
test('two offline clients converge and do not duplicate events',async()=>{const cloud=new MockCloud(),b=event('movement',{...a.data,kind:'expense',cents:30}),one=local([a]),two=local([b]);await synchronize(cloud,secret,one);await synchronize(cloud,secret,two);await synchronize(cloud,secret,one);assert.equal(one.events.length,2);assert.equal(two.events.length,2);assert.equal(cloud.files.size,2);await synchronize(cloud,secret,two);assert.equal(cloud.files.size,2)});
test('wrong cloud password prevents uploads and merge',async()=>{const cloud=new MockCloud();await synchronize(cloud,secret,local([a]));const b=local([]);await assert.rejects(synchronize(cloud,'wrong passphrase longer than twelve',b));assert.equal(b.events.length,0);assert.equal(cloud.files.size,1)});
