import test from 'node:test';
import assert from 'node:assert/strict';
import{pbkdf2Sync,createCipheriv,randomBytes}from 'node:crypto';
import{importAndroid,fields}from '../android.js';
import{project,event}from '../model.js';
import{exportCsv,importCsv}from '../csv.js';
const i=n=>{const b=Buffer.alloc(4);b.writeInt32BE(n);return b};
const l=n=>{const b=Buffer.alloc(8);b.writeBigInt64BE(BigInt(n));return b};
const blob=v=>{const b=Buffer.from(v);return Buffer.concat([i(b.length),b])};
const str=blob;
const pass='android test password';
function fixture(v){const salt=randomBytes(16),iv=randomBytes(12),at=Date.parse('2025-01-01T00:00:00Z');const data=Buffer.concat([str('owner'),str('device'),str('Test'),blob([]),...(v===2?[blob([])]:[]),i(2),str('account-event'),str('owner'),str('device'),str(''),str('ACCOUNT_CREATED'),blob('account|owner|Conto|CASH|EUR|1000|ACTIVE'),l(at),blob([]),i(1),str('movement-event'),str('owner'),str('device'),str(''),str('EXPENSE_CREATED'),blob('1|EXPENSE|250|EUR|Cibo|Nota\\|test|20089|account'),l(at+1),blob([]),i(1)]);const cipher=createCipheriv('aes-256-gcm',pbkdf2Sync(pass,salt,120000,32,'sha256'),iv);const encrypted=Buffer.concat([cipher.update(data),cipher.final(),cipher.getAuthTag()]);return Buffer.concat([Buffer.from('MMB'),i(v),blob(salt),blob(iv),blob(encrypted)])}
test('MMB v1/v2 decoding via independent Node crypto fixture',async()=>{for(const v of [1,2]){const raw=fixture(v),r=await importAndroid(raw,pass),p=project(r.events);assert.equal(r.sourceEvents,2);assert.equal(r.unsupported.length,0);assert.equal(p.account[0].initial,1000);assert.equal(p.movement[0].note,'Nota|test');assert.equal(p.movement[0].cents,250);await assert.rejects(importAndroid(raw,'wrong'))}});
test('Android escaped fields and malformed escapes',()=>{assert.deepEqual(fields('a\\|b|c\\\\d'),['a|b','c\\d']);assert.throws(()=>fields('a\\'))});
test('CSV multiline quoted field roundtrip and deduplication',()=>{const e=event('movement',{kind:'income',cents:100,currency:'EUR',date:'2025-01-01',category:'A,B',note:'"ciao"\nseconda',account:''});const raw=exportCsv(project([e]));const imported=importCsv(raw,[]);assert.equal(imported.events[0].data.note,e.data.note);assert.equal(importCsv(raw,[e]).duplicates,1);assert.throws(()=>importCsv('bad,header',[]))});
