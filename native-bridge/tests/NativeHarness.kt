import it.moneymanager.app.sync.*
import it.moneymanager.app.event.*
import it.moneymanager.app.identity.EventDigest
import it.moneymanager.app.transport.security.*
import it.moneymanager.app.transport.wifi.*
import java.security.*
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import java.net.ServerSocket
import kotlinx.coroutines.runBlocking

fun main(args: Array<String>) = runBlocking {
 val peerUser=args[0]; val peerDevice=args[1]; val peerKey=KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(args[2])))
 val user=peerUser; val device="11111111-1111-4111-8111-111111111111"; val pair=KeyPairGenerator.getInstance("EC").apply{initialize(256)}.generateKeyPair()
 val raw=Event("native-event-1",user,device,null,EventType.INCOME_CREATED,"1|INCOME|1250|EUR|Test|Android|20089|".toByteArray(),1735689600000L)
 val signed=raw.copy(signature=Signature.getInstance("SHA256withECDSA").apply{initSign(pair.private);update(EventDigest.canonicalBytes(raw))}.sign())
 val accepted=mutableListOf<Event>(signed)
 val store=object:EventSyncStore {
  override suspend fun eventIds()=accepted.map{it.eventId}.toSet()
  override suspend fun eventsByIds(ids:Set<String>)=accepted.filter{it.eventId in ids}
  override suspend fun append(events:List<Event>):Set<String>{for(e in events){require(e.authorId==user && e.deviceId==peerDevice); require(Signature.getInstance("SHA256withECDSA").apply{initVerify(peerKey);update(EventDigest.canonicalBytes(e))}.verify(e.signature));accepted.add(e)};return events.map{it.eventId}.toSet()}
 }
 val ss=ServerSocket(0,1,java.net.InetAddress.getByName("127.0.0.1"))
 println("${ss.localPort}|${Base64.getEncoder().encodeToString(pair.public.encoded)}|$device");System.out.flush()
 ss.use { val sock=it.accept(); val conn=TlsPeerConnection(sock,TlsIdentity(pair.private,pair.public.encoded),TlsPeerTrust(listOf(peerKey.encoded)),true);try{AuthenticatedPeerHandler(user,device,pair.public.encoded,pair.private,mapOf(PeerAuthenticator.peerKeyId(peerUser,peerDevice) to peerKey),SyncEngine(store)).handle(conn,conn.receive());println("OK ${accepted.size}")}finally{conn.close()} }
}
