package it.moneymanager.app

import android.content.Intent
import android.util.Base64
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import it.moneymanager.app.identity.DeviceIdentity
import it.moneymanager.app.identity.TrustedKeyRegistry
import it.moneymanager.app.sync.SyncService
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.interfaces.ECPublicKey
import java.security.spec.X509EncodedKeySpec
import java.util.UUID
import kotlinx.coroutines.delay
import org.json.JSONObject

private fun pin(raw: ByteArray) = MessageDigest.getInstance("SHA-256").digest(raw).joinToString("") { "%02x".format(it) }
private fun normalizePin(value: String) = value.lowercase().replace(Regex("[\\s:-]"), "")

/** Pairing is deliberately local and requires independent fingerprint confirmation. */
@Composable
fun PeerPairingPanel(identity: DeviceIdentity, registry: TrustedKeyRegistry) {
    val context = LocalContext.current
    var open by remember { mutableStateOf(false) }
    var listening by remember { mutableStateOf(false) }
    var json by remember { mutableStateOf("") }
    var fingerprint by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var revision by remember { mutableIntStateOf(0) }
    var revoke by remember { mutableStateOf<String?>(null) }
    val peers = remember(revision) { registry.entries().filter { it.userId == identity.userId.value && it.deviceId != identity.deviceId.value } }
    val publicInfo = remember(identity) { JSONObject().put("userId", identity.userId.value).put("deviceId", identity.deviceId.value).put("publicKey", Base64.encodeToString(identity.publicKeyEncoded, Base64.NO_WRAP)).put("fingerprint", pin(identity.publicKeyEncoded)).toString(2) }
    LaunchedEffect(listening) { if (listening) { delay(120_000); listening = false } }
    OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp)) { Text("P2P web · associa PC") }
    if (open) AlertDialog(onDismissRequest = { open = false }, title = { Text("P2P locale con PC") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Identità pubblica di questo telefono. Copiala sul PC e confronta l’impronta tramite un canale indipendente.")
            SelectionContainer { Text(publicInfo) }
            OutlinedTextField(json, { json = it }, label = { Text("JSON identità pubblica del bridge") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
            OutlinedTextField(fingerprint, { fingerprint = it }, label = { Text("SHA-256 verificata separatamente") }, modifier = Modifier.fillMaxWidth())
            Button(onClick = {
                message = runCatching {
                    val obj = JSONObject(json)
                    val user = obj.getString("userId"); val device = obj.getString("deviceId")
                    require(user == identity.userId.value && device != identity.deviceId.value) { "Serve un altro dispositivo della stessa identità utente" }
                    require(UUID.fromString(device).toString() == device) { "Device ID non valido" }
                    val raw = Base64.decode(obj.getString("publicKey"), Base64.NO_WRAP)
                    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(raw)) as ECPublicKey
                    require(key.params.curve.field.fieldSize == 256 && raw.contentEquals(key.encoded)) { "Chiave EC non valida" }
                    require(normalizePin(fingerprint) == pin(raw)) { "Impronta non corrispondente" }
                    val existing = registry.entries().firstOrNull { it.userId == user && it.deviceId == device }
                    require(existing == null || (existing.active && existing.publicKey.encoded.contentEquals(raw))) { "Dispositivo revocato o chiave diversa: non sovrascrivere" }
                    registry.trust(user, device, raw); revision++; json = ""; fingerprint = ""
                    "PC approvato. Avvia l’ascolto e sincronizza dal PC."
                }.getOrElse { it.message ?: "Associazione non riuscita" }
            }, enabled = !listening) { Text("Approva dispositivo verificato") }
            peers.forEach { peer ->
                SelectionContainer { Text("${peer.deviceId}\n${pin(peer.publicKey.encoded)}\n${if (peer.active) "Attivo" else "Revocato"}") }
                if (peer.active) OutlinedButton(onClick = { revoke = peer.deviceId }, enabled = !listening) { Text("Revoca accesso locale") }
            }
            Button(onClick = {
                message = runCatching {
                    val intent = Intent(context, SyncService::class.java).putExtra(SyncService.EXTRA_DEVICE_ID, identity.deviceId.value).putExtra(SyncService.EXTRA_LABEL, identity.displayName).putExtra(SyncService.EXTRA_BRIDGE_LISTEN, true)
                    ContextCompat.startForegroundService(context, intent); listening = true
                    "Ascolto locale per 120 secondi. Il PC deve essere sulla stessa rete o collegato via RFCOMM."
                }.getOrElse { it.message ?: "Avvio non riuscito" }
            }, enabled = !listening && peers.any { it.active }) { Text("Ascolta P2P per 120 secondi") }
            if (listening) OutlinedButton(onClick = { context.stopService(Intent(context, SyncService::class.java)); listening = false; message = "Ascolto arrestato" }) { Text("Arresta ascolto") }
            Text(message)
        }
    }, confirmButton = { TextButton(onClick = { open = false }) { Text("Chiudi") } })
    revoke?.let { device -> AlertDialog(onDismissRequest = { revoke = null }, title = { Text("Revoca dispositivo?") }, text = { Text("Il PC non potrà più aprire nuove sessioni con questo telefono. Le copie già ricevute non vengono cancellate.") }, confirmButton = { TextButton(onClick = { registry.revoke(identity.userId.value, device); revision++; revoke = null }) { Text("Revoca") } }, dismissButton = { TextButton(onClick = { revoke = null }) { Text("Annulla") } }) }
}
