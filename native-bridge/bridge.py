"""Local Money Manager native protocol v2 adapter. No hosted service or telemetry."""
import argparse
import base64
import datetime as dt
import getpass
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import socket
import ssl
import struct
import tempfile
import time
import threading
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import uuid
from dataclasses import dataclass, replace
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.x509.oid import NameOID

MAX_FRAME = 50_000_000
BEACON = 'MONEY_MANAGER_P2P_V1'
ID = re.compile(r'[A-Za-z0-9._:-]{1,250}\Z')
TYPES = set('INCOME_CREATED EXPENSE_CREATED TRANSFER_CREATED ACCOUNT_CREATED CATEGORY_CREATED ACCOUNT_ARCHIVED GROUP_CREATED MEMBER_ADDED SHARED_EXPENSE_CREATED SETTLEMENT_CREATED DEVICE_REVOKED PLANNED_EXPENSE_CREATED PLANNED_EXPENSE_CONFIRMED PLANNED_EXPENSE_CANCELLED RECURRING_RULE_CREATED RECURRING_RULE_CANCELLED BUDGET_CREATED BUDGET_UPDATED CONTRIBUTION_CREATED COMMON_CASH_EXPENSE_CREATED GROUP_INVITATION_CREATED TRANSACTION_UPDATED TRANSACTION_DELETED CATEGORY_DELETED GROUP_ARCHIVED GROUP_UNARCHIVED SHARED_EXPENSE_UPDATED SHARED_EXPENSE_DELETED MEMBER_REMOVED CONTRIBUTION_UPDATED CONTRIBUTION_DELETED COMMON_CASH_EXPENSE_UPDATED COMMON_CASH_EXPENSE_DELETED TRANSACTION_SCHEDULED'.split())

def check(ok, message):
    if not ok: raise ValueError(message)

def b64(b): return base64.b64encode(b).decode('ascii')
def un64(s): return base64.b64decode(s, validate=True)
def url64(b): return base64.urlsafe_b64encode(b).decode('ascii').rstrip('=')
def unurl(s): return base64.b64decode(s+'='*(-len(s)%4), altchars=b'-_', validate=True)
def blob(b): return struct.pack('>I', len(b))+b
def string(s): return blob(s.encode('utf-8'))
def public_bytes(key): return key.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
def public_key(raw):
    key=serialization.load_der_public_key(raw)
    check(isinstance(key, ec.EllipticCurvePublicKey) and isinstance(key.curve, ec.SECP256R1), 'Expected P-256 public key')
    return key

def fingerprint(raw): return hashlib.sha256(raw).hexdigest()
def normalize_fp(s): return re.sub(r'[\s:-]', '', s).lower()
def valid_id(s): return isinstance(s,str) and ID.fullmatch(s) is not None

def transcript(purpose, user, device, responder_user, responder_device, challenge):
    return b''.join(map(string,[purpose,'2',user,device,responder_user,responder_device]))+blob(challenge)

@dataclass(frozen=True)
class Event:
    id: str
    author: str
    device: str
    group: str
    kind: str
    at: int
    payload: bytes
    signature: bytes
    schema: int=1

    def digest(self):
        return b''.join(map(string,[self.id,self.author,self.device,self.group,self.kind]))+blob(self.payload)+struct.pack('>qI',self.at,self.schema)

    def encode(self):
        return ','.join(url64(s.encode('utf-8')) for s in [self.id,self.author,self.device,self.group,self.kind,str(self.at),self.payload.hex(),self.signature.hex(),str(self.schema)])

    @classmethod
    def decode(cls,raw):
        f=[unurl(v).decode('utf-8') for v in raw.split(',')]
        check(len(f)==9,'Invalid event fields')
        e=cls(f[0],f[1],f[2],f[3],f[4],int(f[5]),bytes.fromhex(f[6]),bytes.fromhex(f[7]),int(f[8]))
        check(all(map(valid_id,[e.id,e.author,e.device])) and (not e.group or valid_id(e.group)) and e.kind in TYPES and 0<=e.at<=253402300799999 and 1<=e.schema<=2147483647 and len(e.payload)<=10_000_000 and 0<len(e.signature)<=4096,'Invalid event envelope')
        return e

    def verify(self, keys):
        key=keys.get((self.author,self.device))
        check(key is not None,'Missing verified historical key: '+self.author+' / '+self.device)
        public_key(key).verify(self.signature,self.digest(),ec.ECDSA(hashes.SHA256()))

def exact(sock,n):
    out=bytearray()
    while len(out)<n:
        part=sock.recv(min(65536,n-len(out)))
        check(part,'Peer closed the connection');out.extend(part)
    return bytes(out)

def send(sock,message):
    raw=message.encode('utf-8');check(0<len(raw)<=MAX_FRAME,'Frame too large');sock.sendall(blob(raw))

def receive(sock,kind):
    n=struct.unpack('>I',exact(sock,4))[0];check(0<n<=MAX_FRAME,'Invalid frame length')
    f=exact(sock,n).decode('utf-8').split('|')
    check(len(f)>=3 and f[0]==kind and f[1]=='2','Unexpected native protocol message (v2 required)')
    return f

def ids(f):
    check(len(f)==3,'Invalid inventory');values=f[2].split(',') if f[2] else []
    check(len(values)<=100000 and len(set(values))==len(values) and all(map(valid_id,values)),'Invalid event inventory');return set(values)

def certificate(key):
    now=dt.datetime.now(dt.timezone.utc);name=x509.Name([x509.NameAttribute(NameOID.COMMON_NAME,'Money Manager P2P')])
    return (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(minutes=1)).not_valid_after(now+dt.timedelta(hours=1)).add_extension(x509.KeyUsage(True,False,False,False,False,False,False,None,None),critical=True).sign(key,hashes.SHA256()))

def peer_pin(sock, expected):
    cert=x509.load_der_x509_certificate(sock.getpeercert(binary_form=True));key=cert.public_key();now=dt.datetime.now(dt.timezone.utc)
    check(hmac.compare_digest(public_bytes(key),expected),'TLS peer public key does not match approved pin')
    check(cert.not_valid_before_utc<=now<=cert.not_valid_after_utc and cert.subject==cert.issuer,'Peer certificate invalid/expired')
    key.verify(cert.signature,cert.tbs_certificate_bytes,ec.ECDSA(cert.signature_hash_algorithm))

def connect_tls(raw,key_path,password,key,expected):
    ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT);ctx.minimum_version=ssl.TLSVersion.TLSv1_2;ctx.maximum_version=ssl.TLSVersion.TLSv1_2
    # Android uses ephemeral self-signed certs: validate SPKI pin, validity and self-signature BEFORE any application bytes.
    ctx.check_hostname=False;ctx.verify_mode=ssl.CERT_NONE
    with tempfile.TemporaryDirectory() as d:
        cert_path=Path(d)/'cert.pem';cert_path.write_bytes(certificate(key).public_bytes(serialization.Encoding.PEM));ctx.load_cert_chain(str(cert_path),str(key_path),password)
    tls=None
    try:
        tls=ctx.wrap_socket(raw,server_hostname=None);peer_pin(tls,expected);return tls
    except BaseException:
        (tls or raw).close();raise

def exchange(sock,user,device,key,peer,keys,push=()):
    check(peer['userId']==user,'Personal sync requires the same native user ID')
    challenge=os.urandom(32);pub=public_bytes(key.public_key())
    sig=key.sign(transcript('MoneyManager-auth-request',user,device,'','',challenge),ec.ECDSA(hashes.SHA256()))
    send(sock,'|'.join(['AUTH_REQ','2',user,device,challenge.hex(),pub.hex(),sig.hex()]))
    f=receive(sock,'AUTH_RES');check(len(f)==6 and f[2]==peer['userId'] and f[3]==peer['deviceId'] and hmac.compare_digest(bytes.fromhex(f[4]),challenge),'Wrong peer identity/challenge')
    public_key(un64(peer['publicKey'])).verify(bytes.fromhex(f[5]),transcript('MoneyManager-auth-response',user,device,f[2],f[3],challenge),ec.ECDSA(hashes.SHA256()))
    send(sock,'META|2|');inventory=ids(receive(sock,'META'));send(sock,'MISSING|2|'+','.join(sorted(inventory)))
    f=receive(sock,'EVENTS');check(len(f)==3,'Invalid events response');events=[Event.decode(s) for s in f[2].split(';')] if f[2] else []
    check(len(events)==len(inventory) and {e.id for e in events}==inventory,'Incomplete/duplicate native event response')
    revoked=set()
    for e in sorted(events,key=lambda e:e.at):
        e.verify(keys);check(e.group or e.author==user,'Private event of another user')
        if e.kind=='DEVICE_REVOKED':
            v=e.payload.decode('utf-8').split('|');check(len(v)==2 and v[0]==e.author,'Invalid revocation');revoked.add(tuple(v))
        else: check((e.author,e.device) not in revoked,'Event from revoked device')
    check((user,device) not in revoked and (peer['userId'],peer['deviceId']) not in revoked,'Device revoked')
    existing={e.id:e for e in events};new=[]
    for e in push:
        e.verify(keys);check(e.author==user and e.device==device and not e.group and e.kind in ('INCOME_CREATED','EXPENSE_CREATED'),'Unsupported outgoing event')
        if e.id in existing:
            old=existing[e.id];check(old.author==e.author and old.kind==e.kind and old.payload==e.payload and old.at==e.at,'Existing native event differs; refusing overwrite')
        else: new.append(e)
    check(len({e.id for e in new})==len(new),'Duplicate outgoing ID')
    send(sock,'EVENTS|2|'+ ';'.join(e.encode() for e in new));ack=ids(receive(sock,'ACK'));check(ack=={e.id for e in new},'Native acknowledgement incomplete')
    return sorted(events+new,key=lambda e:e.at)

def derive(password,salt,iterations): return hashlib.pbkdf2_hmac('sha256',password.encode('utf-8'),salt,iterations,32)
def encrypt_peer(events,user,device,pub,password):
    # Native MMB v2 envelope, no recovery key. Only for web import (.mmpeer), not identity restore.
    salt=os.urandom(16);nonce=os.urandom(12)
    raw=bytearray(string(user)+string(device)+string('')+blob(pub)+blob(b'')+struct.pack('>I',len(events)))
    for e in events:
        raw.extend(b''.join(map(string,[e.id,e.author,e.device,e.group,e.kind]))+blob(e.payload)+struct.pack('>q',e.at)+blob(e.signature)+struct.pack('>I',e.schema))
        check(len(raw)<MAX_FRAME-16,'Export too large')
    return b'MMB'+struct.pack('>I',2)+blob(salt)+blob(nonce)+blob(AESGCM(derive(password,salt,120000)).encrypt(nonce,bytes(raw),None))

def outgoing(raw,password,user,device,key):
    check(len(raw)<=MAX_FRAME,'Outgoing file too large');box=json.loads(raw);check(box.get('format')=='mm-web-backup' and box.get('v')==1,'Invalid web export format')
    salt,iv=un64(box['salt']),un64(box['iv']);check(len(salt)==16 and len(iv)==12,'Invalid encrypted export')
    rows=json.loads(AESGCM(derive(password,salt,600000)).decrypt(iv,un64(box['data']),b'mm-web-backup-v1'));check(isinstance(rows,list) and len(rows)<=10000,'Invalid outgoing batch')
    out=[]
    for r in rows:
        d=r['data'];check(r.get('entity')=='movement' and r.get('op')=='put' and not d.get('account') and r.get('id') and not r['id'].startswith('android:'),'Only new unassigned web movements may be sent')
        rid=str(uuid.UUID(r['record']));check(rid==r['record'],'Invalid movement ID');kind=d['kind'];check(kind in ('income','expense') and type(d['cents']) is int and 0<d['cents']<=9007199254740991 and re.fullmatch('[A-Z]{3}',d['currency']),'Invalid movement')
        check(isinstance(d['category'],str) and 0<len(d['category'].strip())<=500 and isinstance(d['note'],str) and len(d['note'])<=4000,'Invalid movement text')
        date=dt.date.fromisoformat(d['date']);day=(date-dt.date(1970,1,1)).days;at=dt.datetime.fromisoformat(r['at'].replace('Z','+00:00'));check(at.tzinfo is not None,'Invalid event time');ms=int(at.timestamp()*1000);check(0<=ms<=int(time.time()*1000)+300000,'Invalid event time')
        txid=(uuid.UUID(rid).int % (2**63-1)) or 1
        values=[str(txid),kind.upper(),str(d['cents']),d['currency'],d['category'],d['note'],str(day),''];payload='|'.join(v.replace('\\','\\\\').replace('|','\\|') for v in values).encode('utf-8')
        e=Event(rid,user,device,'',kind.upper()+'_CREATED',ms,payload,b'');out.append(replace(e,signature=key.sign(e.digest(),ec.ECDSA(hashes.SHA256()))))
    check(len({e.id for e in out})==len(out),'Duplicate movements');return out

def write_private(path,data,overwrite=False):
    path=Path(path);flags=os.O_WRONLY|os.O_CREAT|(os.O_TRUNC if overwrite else os.O_EXCL)
    if hasattr(os,'O_NOFOLLOW'): flags|=os.O_NOFOLLOW
    fd=os.open(path,flags,0o600)
    with os.fdopen(fd,'wb') as f: f.write(data)

def save_config(root,cfg):
    with tempfile.NamedTemporaryFile(dir=root,delete=False) as f:
        f.write(json.dumps(cfg,indent=2).encode());name=f.name
    os.replace(name,root/'identity.json')

def ask_password(label,confirm=False):
    value=getpass.getpass(label+': ');check(len(value)>=12,'Use at least 12 characters')
    if confirm: check(value==getpass.getpass('Repeat: '),'Passphrases differ')
    return value

def public_info(cfg): return {k:cfg[k] for k in ('userId','deviceId','publicKey')}
def discover(device):
    found=[]
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1);s.settimeout(.4);s.sendto((BEACON+'|DISCOVER|'+device).encode(),('255.255.255.255',43870));end=time.monotonic()+2
        while time.monotonic()<end:
            try: raw,addr=s.recvfrom(1024)
            except socket.timeout: continue
            try:
                f=raw.decode().split('|');check(len(f)==7 and f[:2]==[BEACON,'RESPONSE'],'Bad beacon');pub=unurl(f[6]);public_key(pub);found.append({'host':addr[0],'userId':f[4],'deviceId':f[5],'publicKey':b64(pub),'fingerprint':fingerprint(pub),'untrusted':True})
            except Exception: continue
    return found

# Loopback app host; no wildcard bind, no CORS, strict Host/Origin checks and per-launch CSRF token.
STATIC = set('index.html style.css app.js config.js group-share.js collab.js collab-sync.js native-peer.js model.js crypto.js vault.js android.js sync.js csv.js bank.js xlsx.js sw.js manifest.webmanifest icon.svg icon-192.png icon-512.png'.split())
MIME = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'}

def make_server(dist,port,synchronize,allow_push=False):
    dist=Path(dist).resolve();check(all((dist/f).is_file() for f in STATIC),'Run npm run build first')
    token=secrets.token_urlsafe(32);gate=threading.Lock()
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass # no request or financial logs
        def setup(self): super().setup();self.connection.settimeout(35)
        def allowed_host(self): return self.headers.get('Host')=='127.0.0.1:'+str(self.server.server_port)
        def reply(self,status,data=b'',mime='text/plain; charset=utf-8'):
            self.send_response(status);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer');self.send_header('Cross-Origin-Resource-Policy','same-origin');self.send_header('X-Frame-Options','DENY');self.send_header('Content-Security-Policy',"frame-ancestors 'none'");self.end_headers();self.wfile.write(data)
        def do_GET(self):
            if not self.allowed_host(): return self.reply(403)
            if self.path=='/__mmpeer/status': return self.reply(200,json.dumps({'protocol':'mm-native-bridge-v1','token':token,'allowPush':allow_push}).encode(),'application/json')
            f='index.html' if self.path=='/' else self.path.removeprefix('/')
            if f not in STATIC:return self.reply(404)
            self.reply(200,(dist/f).read_bytes(),MIME[Path(f).suffix])
        def do_POST(self):
            if not self.allowed_host() or self.path!='/__mmpeer/sync' or self.headers.get('Origin')!='http://127.0.0.1:'+str(self.server.server_port) or not hmac.compare_digest(self.headers.get('X-MM-Peer-Token',''),token) or self.headers.get('Content-Type')!='application/json': return self.reply(403)
            if not gate.acquire(blocking=False):return self.reply(409,b'Sync busy')
            try:
                n=int(self.headers.get('Content-Length','0'));check(0<n<=MAX_FRAME,'Request size invalid');body=json.loads(self.rfile.read(n));secret=body['secret'];raw=body.get('outgoing');check(isinstance(secret,str) and 32<=len(secret)<=128 and (raw is None or allow_push and isinstance(raw,str)),'Push disabled or malformed request');self.reply(200,synchronize(secret,raw),'application/octet-stream')
            except Exception as e:
                # Explicit user-action diagnostics only, no payloads in logs.
                msg=str(e) if isinstance(e,ValueError) else 'Native sync failed: '+type(e).__name__
                self.reply(502,msg[:300].encode('utf-8'))
            finally:gate.release()
    return ThreadingHTTPServer(('127.0.0.1',port),Handler)

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--profile',default=str(Path.home()/'.money-manager-peer'));sub=p.add_subparsers(dest='cmd',required=True)
    q=sub.add_parser('init');q.add_argument('--user',required=True)
    sub.add_parser('identity');sub.add_parser('discover')
    q=sub.add_parser('trust');q.add_argument('--peer',required=True);q.add_argument('--fingerprint',required=True)
    for command in ('sync','serve'):
        q=sub.add_parser(command);q.add_argument('--device',required=True);q.add_argument('--host');q.add_argument('--port',type=int,default=43871);q.add_argument('--bluetooth');q.add_argument('--channel',type=int)
        if command=='sync':q.add_argument('--out',required=True);q.add_argument('--push')
        else:q.add_argument('--dist',default='dist');q.add_argument('--listen',type=int,default=8765);q.add_argument('--allow-push',action='store_true')
    a=p.parse_args();root=Path(a.profile).expanduser();key_path=root/'identity.pem'
    if a.cmd=='init':
        user=str(uuid.UUID(a.user));root.mkdir(mode=0o700,parents=True,exist_ok=False);key=ec.generate_private_key(ec.SECP256R1());password=ask_password('New bridge identity passphrase',True)
        write_private(key_path,key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.BestAvailableEncryption(password.encode())));cfg={'userId':user,'deviceId':str(uuid.uuid4()),'publicKey':b64(public_bytes(key.public_key())),'trusted':[]};save_config(root,cfg)
    else: cfg=json.loads((root/'identity.json').read_text())
    if a.cmd in ('init','identity'):
        print(json.dumps({**public_info(cfg),'fingerprint':fingerprint(un64(cfg['publicKey']))},indent=2));return
    if a.cmd=='discover': print(json.dumps(discover(cfg['deviceId']),indent=2));return
    if a.cmd=='trust':
        peer=json.loads(Path(a.peer).read_text());raw=un64(peer['publicKey']);public_key(raw);check(valid_id(peer['userId']) and valid_id(peer['deviceId']) and normalize_fp(a.fingerprint)==fingerprint(raw),'Unverified fingerprint or identity');peer=public_info(peer);check(not any(x['userId']==peer['userId'] and x['deviceId']==peer['deviceId'] and x['publicKey']!=peer['publicKey'] for x in cfg['trusted']),'Existing device pin differs');cfg['trusted']=[x for x in cfg['trusted'] if (x['userId'],x['deviceId'])!=(peer['userId'],peer['deviceId'])]+[peer];save_config(root,cfg);print('Peer approved.');return
    peer=next((x for x in cfg['trusted'] if x['userId']==cfg['userId'] and x['deviceId']==a.device),None);check(peer,'Approve the exact native device first');check(bool(a.host)!=bool(a.bluetooth),'Specify one transport: --host or --bluetooth');
    if a.cmd=='sync':check(a.out.endswith('.mmpeer') and not Path(a.out).exists(),'Use a new .mmpeer output file')
    password=ask_password('Bridge identity passphrase');key=serialization.load_pem_private_key(key_path.read_bytes(),password.encode());check(public_bytes(key.public_key())==un64(cfg['publicKey']),'Identity key mismatch')
    keys={(x['userId'],x['deviceId']):un64(x['publicKey']) for x in cfg['trusted']};keys[(cfg['userId'],cfg['deviceId'])]=un64(cfg['publicKey']);push=[]
    def roundtrip(push,secret):
        if a.host: raw=socket.create_connection((a.host,a.port),timeout=15)
        else:
            check(hasattr(socket,'AF_BLUETOOTH') and a.channel and 1<=a.channel<=30,'RFCOMM requires Linux, OS pairing and a valid SDP channel');raw=socket.socket(socket.AF_BLUETOOTH,socket.SOCK_STREAM,socket.BTPROTO_RFCOMM);raw.settimeout(15);raw.connect((a.bluetooth,a.channel))
        with connect_tls(raw,key_path,password,key,un64(peer['publicKey'])) as tls: events=exchange(tls,cfg['userId'],cfg['deviceId'],key,peer,keys,push)
        return encrypt_peer(events,cfg['userId'],cfg['deviceId'],un64(cfg['publicKey']),secret),len(events)
    if a.cmd=='serve':
        if a.allow_push:check(input('Allow the local browser to send new unassigned movements to this Android device? Type SEND: ')=='SEND','Cancelled')
        def handler(secret,raw):
            batch=outgoing(raw,secret,cfg['userId'],cfg['deviceId'],key) if raw else []
            return roundtrip(batch,secret)[0]
        with make_server(a.dist,a.listen,handler,a.allow_push) as server:
            print('Open http://127.0.0.1:'+str(server.server_port)+'/ in your browser. Stop with Ctrl+C.',flush=True);server.serve_forever()
        return
    if a.push:
        push=outgoing(Path(a.push).read_bytes(),ask_password('Web export passphrase'),cfg['userId'],cfg['deviceId'],key);check(input('Send '+str(len(push))+' new personal movements to approved Android device? Type SEND: ')=='SEND','Cancelled')
    export_password=ask_password('Encrypted web import passphrase',True)
    result,count=roundtrip(push,export_password)
    write_private(a.out,result);print('Verified '+str(count)+' events. Import the encrypted .mmpeer file in the web app.')

if __name__=='__main__':
    try: main()
    except (Exception,KeyboardInterrupt) as e: raise SystemExit('Bridge stopped: '+str(e))
