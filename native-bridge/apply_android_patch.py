"""Apply explicit P2P pairing UI to a separate checkout of the original APK source."""
import argparse
from pathlib import Path

def replace_once(text,old,new):
    if text.count(old)!=1: raise ValueError('Original source differs at: '+old[:100])
    return text.replace(old,new,1)

def apply(root):
    base=Path(root)/'app/src/main/java/it/moneymanager/app';activity=base/'MainActivity.kt';service=base/'sync/SyncService.kt';panel=base/'PeerPairingPanel.kt'
    a=activity.read_text();s=service.read_text()
    if 'PeerPairingPanel(identity, trustedKeys)' in a or panel.exists() or 'EXTRA_BRIDGE_LISTEN' in s: raise ValueError('Overlay already applied or checkout has custom changes; inspect manually')
    a=replace_once(a,'import androidx.compose.runtime.remember','import androidx.compose.runtime.remember\nimport androidx.compose.foundation.layout.Box\nimport androidx.compose.foundation.layout.Column\nimport androidx.compose.foundation.layout.fillMaxSize\nimport androidx.compose.ui.Modifier')
    a=replace_once(a,'                MoneyManagerApp(\n','                Column(Modifier.fillMaxSize()) {\n                    PeerPairingPanel(identity, trustedKeys)\n                    Box(Modifier.weight(1f)) {\n                        MoneyManagerApp(\n')
    a=replace_once(a,'                )\n            }\n        }\n    }\n}', '                        )\n                    }\n                }\n            }\n        }\n    }\n}')
    s=replace_once(s,'    private val serviceScope','    private val activeRound = java.util.concurrent.atomic.AtomicBoolean(false)\n    private val serviceScope')
    s=replace_once(s,'        val deviceId = intent?', '        if (!activeRound.compareAndSet(false, true)) return START_NOT_STICKY\n        val bridgeListen = intent?.getBooleanExtra(EXTRA_BRIDGE_LISTEN, false) == true\n        val deviceId = intent?')
    s=replace_once(s,'        serviceScope.launch {\n', '        serviceScope.launch {\n            try {\n')
    s=replace_once(s,'            val peers = LanSyncCoordinator', '            if (bridgeListen) {\n                SyncStatusRepository.set(SyncStatus.Pending("Ascolto P2P bridge per 120 secondi"))\n                kotlinx.coroutines.delay(120_000)\n                return@launch\n            }\n            val peers = LanSyncCoordinator')
    s=replace_once(s,'            stopSelf(startId)\n        }', '            } finally {\n                stopSelf()\n            }\n        }')
    s=replace_once(s,'        const val EXTRA_DEVICE_ID', '        const val EXTRA_BRIDGE_LISTEN = "bridge_listen"\n        const val EXTRA_DEVICE_ID')
    panel_text=(Path(__file__).parent/'overlay/PeerPairingPanel.kt').read_text()
    # All source markers validated before making any changes.
    activity.write_text(a);service.write_text(s);panel.write_text(panel_text)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('android_checkout');a=p.parse_args();apply(a.android_checkout);print('Pairing overlay applied. Build and sign the APK in this checkout.')
