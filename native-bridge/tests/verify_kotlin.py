"""Optional JVM integration against a local checkout of original Android source."""
import argparse
import subprocess
import tempfile
from pathlib import Path
import sys
import socket
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from bridge import *

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('android_checkout');p.add_argument('--classpath',required=True,help='coroutines-core-jvm + bcprov + bcpkix + bcutil jars');a=p.parse_args()
    root=Path(a.android_checkout)/'app/src/main/java/it/moneymanager/app';src=['event/Event.kt','event/EventType.kt','identity/EventDigest.kt','sync/SyncProtocol.kt','sync/SyncPorts.kt','sync/PeerAuthentication.kt','sync/AuthenticatedPeerHandler.kt','transport/security/TlsPeerConnection.kt','transport/wifi/WifiLanTransport.kt']
    with tempfile.TemporaryDirectory() as d:
        d=Path(d);jar=d/'native.jar';subprocess.run(['kotlinc',str(Path(__file__).parent/'NativeHarness.kt'),*[str(root/s) for s in src],'-cp',a.classpath,'-include-runtime','-d',str(jar)],check=True)
        user,device=str(uuid.uuid4()),str(uuid.uuid4());key=ec.generate_private_key(ec.SECP256R1());pub=public_bytes(key.public_key());password='synthetic local test 2026';key_path=d/'key.pem';key_path.write_bytes(key.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.BestAvailableEncryption(password.encode())))
        e=Event(str(uuid.uuid4()),user,device,'','EXPENSE_CREATED',1735776000000,b'2|EXPENSE|155|EUR|Food|Web|20090|',b'');e=replace(e,signature=key.sign(e.digest(),ec.ECDSA(hashes.SHA256())))
        proc=subprocess.Popen(['java','-cp',str(jar)+os.pathsep+a.classpath,'NativeHarnessKt',user,device,b64(pub)],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
        try:
            port,k,dev=proc.stdout.readline().strip().split('|');peer={'userId':user,'deviceId':dev,'publicKey':k};keys={(user,dev):un64(k),(user,device):pub}
            with connect_tls(socket.create_connection(('127.0.0.1',int(port)),timeout=15),key_path,password,key,un64(k)) as s:events=exchange(s,user,device,key,peer,keys,[e])
            assert len(events)==2 and events[0].id=='native-event-1' and events[1].id==e.id
            assert proc.stdout.readline().strip()=='OK 2';print('Original Kotlin native protocol: bidirectional TLS round trip OK')
        finally:
            if proc.poll() is None:proc.terminate()
            proc.communicate(timeout=10)
if __name__=='__main__':main()
