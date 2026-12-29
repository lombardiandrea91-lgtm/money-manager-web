"""Synthetic phone fixture exercising the real loopback server and encryption."""
import json
from pathlib import Path
import sys
import uuid
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from bridge import Event, ec, make_server, outgoing, encrypt_peer, public_bytes

x=json.loads((Path(__file__).parent/'kotlin-event.json').read_text())
e=Event.decode(x['wire'])
user=x['peer']['userId']
device=str(uuid.uuid4())
key=ec.generate_private_key(ec.SECP256R1())
events={e.id:e}
def handler(secret,raw):
    if raw:
        for event in outgoing(raw,secret,user,device,key):
            events.setdefault(event.id,event)
    return encrypt_peer(list(events.values()),user,device,public_bytes(key.public_key()),secret)
with make_server('dist',0,handler,True) as server:
    print('http://127.0.0.1:'+str(server.server_port)+'/',flush=True)
    server.serve_forever()
