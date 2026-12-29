import test from 'node:test';import assert from 'node:assert/strict';import{event}from '../model.js';import{outgoingMovements,localBridge,connectNative,syncNative}from '../native-peer.js';
const data={kind:'income',cents:100,currency:'EUR',date:'2025-01-01',category:'Test',note:'',account:''};
test('native export only includes new, unassigned, unmodified web movements',()=>{
 const fresh=event('movement',data),edited=event('movement',data),update=event('movement',{...data,cents:200},edited.record),withAccount=event('movement',{...data,account:'account'}),android={...event('movement',data),id:'android:source'},deleted=event('movement',data),tomb=event('movement',null,deleted.record,'delete'),mirrored=event('movement',data),nativeMirror={...mirrored,id:'android:'+mirrored.record};
 assert.deepEqual(outgoingMovements([fresh,edited,update,withAccount,android,deleted,tomb,mirrored,nativeMirror]),[fresh]);
});
test('native bridge allowed only at exact loopback origin; push opt-in enforced',async()=>{
 assert.ok(localBridge(new URL('http://127.0.0.1:8765/')));assert.ok(!localBridge(new URL('https://example.com/')));assert.ok(!localBridge(new URL('http://localhost:8765/')));await assert.rejects(connectNative(new URL('https://example.com/'),()=>{throw Error('not called')}));await assert.rejects(syncNative({allowPush:false},[],true));
});
