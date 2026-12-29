# Android Kotlin fixture

`android-kotlin-v2.bin` is a synthetic MMB v2 fixture generated on the JVM by compiling the original `EncryptedBackup.kt`, `Event.kt`, `EventType.kt`, `AccountEventPayload.kt`, `TransactionEventPayload.kt`, `EditEventPayload.kt`, `PlannedExpensePayload.kt`, `BudgetPayload.kt`, `GroupEventPayload.kt` and corresponding domain models from the project archive (snapshot f61687104c38bd4de8073b611b071186cf314ff6). No real user data, account credentials or private keys are present. Password: `kotlin fixture only 2026` (public test value).

12 events cover account creation, transaction creation/update, transfer, planned confirmation, budget, group, participant, shared expense and member archival. The source codec is real; events are synthetic and unsigned. This is not a physical-device migration test or proof of Android signature verification.
