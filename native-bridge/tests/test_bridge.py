import datetime as dt
import json
from pathlib import Path
import tempfile
import threading
import unittest
import urllib.request
import urllib.error
import sys
import os
import uuid
from dataclasses import replace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from bridge import *

PASS='synthetic bridge test 2026'

class BridgeTests(unittest.TestCase):
    def test_real_kotlin_wire_and_signature(self):
        x=json.loads((Path(__file__).parent/'kotlin-event.json').read_text());p=x['peer'];e=Event.decode(x['wire']);keys={(p['userId'],p['deviceId']):un64(p['publicKey'])}
        e.verify(keys);self.assertEqual(e.encode(),x['wire']);self.assertEqual(e.kind,'INCOME_CREATED')
        with self.assertRaises(Exception):replace(e,payload=e.payload+b'!').verify(keys)
        with self.assertRaises(ValueError):e.verify({})

    def test_pin_and_transcript(self):
        key=ec.generate_private_key(ec.SECP256R1());other=ec.generate_private_key(ec.SECP256R1());cert=certificate(key)
        class Peer:
            def getpeercert(self,**kwargs):return cert.public_bytes(serialization.Encoding.DER)
        peer_pin(Peer(),public_bytes(key.public_key()))
        with self.assertRaises(ValueError):peer_pin(Peer(),public_bytes(other.public_key()))
        self.assertNotEqual(transcript('MoneyManager-auth-request','a','b','','',b'x'*32),transcript('MoneyManager-auth-request','a','c','','',b'x'*32))

    def test_outgoing_and_peer_encryption(self):
        key=ec.generate_private_key(ec.SECP256R1());user,device=str(uuid.uuid4()),str(uuid.uuid4());rid=str(uuid.uuid4());salt=os.urandom(16);iv=os.urandom(12)
        r={'id':str(uuid.uuid4()),'record':rid,'entity':'movement','op':'put','at':'2025-01-02T00:00:00.000Z','data':{'kind':'expense','cents':155,'currency':'EUR','date':'2025-01-02','category':'Food','note':'a | b \\ c','account':''}}
        def wrap(row):return json.dumps({'format':'mm-web-backup','v':1,'salt':b64(salt),'iv':b64(iv),'data':b64(AESGCM(derive(PASS,salt,600000)).encrypt(iv,json.dumps([row]).encode(),b'mm-web-backup-v1'))})
        e=outgoing(wrap(r),PASS,user,device,key)[0];self.assertEqual(e.id,rid);e.verify({(user,device):public_bytes(key.public_key())});self.assertIn(b'a \\| b \\\\ c',e.payload)
        with self.assertRaises(ValueError):outgoing(wrap({**r,'data':{**r['data'],'account':'not-allowed'}}),PASS,user,device,key)
        raw=encrypt_peer([e],user,device,public_bytes(key.public_key()),PASS);self.assertEqual(raw[:7],b'MMB\0\0\0\2');self.assertNotIn(e.payload,raw)
        salt,nonce,cipher=raw[11:27],raw[31:43],raw[47:];clear=AESGCM(derive(PASS,salt,120000)).decrypt(nonce,cipher,None);self.assertIn(e.payload,clear);self.assertIn(e.signature,clear)

    def test_loopback_auth_and_push_default_off(self):
        with tempfile.TemporaryDirectory() as d:
            for f in STATIC:(Path(d)/f).write_text('test')
            calls=[];server=make_server(d,0,lambda secret,outgoing:calls.append((secret,outgoing)) or b'encrypted')
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start();origin='http://127.0.0.1:'+str(server.server_port)
            try:
                with urllib.request.urlopen(origin+'/__mmpeer/status') as r:status=json.load(r)
                self.assertFalse(status['allowPush'])
                def request(headers,payload):return urllib.request.urlopen(urllib.request.Request(origin+'/__mmpeer/sync',data=json.dumps(payload).encode(),headers=headers))
                payload={'secret':'a'*40,'outgoing':None};good={'Content-Type':'application/json','Origin':origin,'X-MM-Peer-Token':status['token']}
                with self.assertRaises(urllib.error.HTTPError) as e:request({**good,'Origin':'https://foreign.invalid'},payload)
                self.assertEqual(e.exception.code,403)
                with self.assertRaises(urllib.error.HTTPError) as e:request({**good,'X-MM-Peer-Token':'wrong'},payload)
                self.assertEqual(e.exception.code,403)
                with self.assertRaises(urllib.error.HTTPError):request(good,{**payload,'outgoing':'not permitted'})
                with request(good,payload) as r:self.assertEqual(r.read(),b'encrypted')
                self.assertEqual(len(calls),1)
                with self.assertRaises(urllib.error.HTTPError):urllib.request.urlopen(urllib.request.Request(origin+'/',headers={'Host':'foreign.invalid'}))
            finally:server.shutdown();server.server_close();thread.join()

if __name__=='__main__':unittest.main()
