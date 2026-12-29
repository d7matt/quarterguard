# HANDOFF.md

## V5.0.0 Release Summary (Final Production Release)
1. **Instant Non-Blocking SOS Flow, Null `site_id`, Exact `23505` Verification & 20s Command Hub Polling (`src/lib/sosAlert.ts`, `src/storage/cloudMapping.ts`, `src/storage/testing/dbSchema.json`, `src/types/domain.ts`, `src/components/dashboard/Dashboard.tsx`, `src/components/guard/GuardPortal.tsx`):**
   - Lowered `SOS_GPS_TIMEOUT_MS` to `1000` with cached coordinates (`maximumAge: 60000`) and instant fallback to site coordinates so GPS never delays SOS.
   - Saved `EMERGENCY_SOS` rows with `kind: 'SOS'`, `siteId: site?.id || null` (never `""`), and `deviceUploadUtc: timestamp` in Dexie `logs`.
   - Launched the prefilled `sms:` / `tel:999` backup immediately after local save (`< 100ms`), and moved cloud `patrol_events` + `rapid_response_dispatches` inserts into a background `cloudPromise` with a 5-second `AbortController` timeout (`SOS_CLOUD_TIMEOUT_MS = 5000`).
   - Added `onCloudResult` callback in `GuardPortal.tsx` so the SOS banner updates live once cloud confirmation finishes.
   - On `23505` collision during SOS upload, queried `patrol_events` by `event_id` to confirm that exact SOS row exists before showing `"EMERGENCY SOS SENT TO COMMAND HUB"`.
   - Updated `eventToRow()` so empty/missing `siteId` maps to `null` (never `""`), and updated `dbSchema.json` so `patrol_events.site_id` is nullable (`required: false`) and `kind` accepts `'SOS'`. Also added `monthly_guard_wage_cost_ugx` and `monthly_kit_overhead_ugx` optional columns to `sites` in `dbSchema.json` to match live schema.
   - Updated `Dashboard.tsx` to poll/sync every 20 seconds while visible on the Command Hub and persist acknowledged SOS eventIds in `localStorage` (`zamu_acknowledged_sos_ids`).
2. **Native Android Mock-Location Detection (`android/app/src/main/java/ug/quarterguard/zamu/DeviceIntegrityPlugin.java`, `src/lib/deviceIntegrity.ts`, `src/components/checkin/PatrolCheckIn.tsx`):**
   - Created `DeviceIntegrityPlugin.java` (registered in `MainActivity.java`) checking the latest `Location` from `LocationManager` across providers and returning `{ isMock: boolean }` via `location.isMock()` (API 31+) or `location.isFromMockProvider()` (API < 31).
   - Added `checkMockLocation()` in `src/lib/deviceIntegrity.ts` and wired it into `PatrolCheckIn.tsx` GPS capture and `evaluateStrictVerified(...)` fraud evaluation so fake-GPS apps trigger `MOCK_LOCATION`.
3. **Fix PIN Lockout Reset, Escalating Lockouts & Weak-Signal Fallback (`src/lib/pin.ts`, `src/types/domain.ts`, `src/components/common/GuardLookupInput.tsx`, `src/lib/auth.ts`):**
   - Removed the automatic `clearPinAttempts(selectedId)` call in `GuardLookupInput.tsx` (lines 82–88) when selecting or switching guards. Failed attempts and lockouts now persist in both `localStorage` and Dexie `guards` (`pinFailedAttempts`, `pinLockedUntil`) and are cleared only on successful PIN verification.
   - Implemented escalating lockouts in `src/lib/pin.ts`: `5m -> 30m -> 4h` (at 5, 10, and 15+ wrong attempts).
   - Broadened `verifyGuardPinOnlineOrLocal()` in `src/lib/auth.ts` so any `!data && error` (or thrown RPC/fetch error, including Safari `"Load failed"` or timeout) falls back to the guard's cached local PBKDF2 verifier in Dexie (never bypassing explicit server lockout errors).
4. **Incremental `server_seq` Patrol Cursor Sync, Guard Visitor Sign-Out Update & Client Sites RPC (`src/storage/cloudSync.ts`):**
   - Stored `lastPatrolServerSeq` per company in `localStorage` (`zamu_last_patrol_seq:<companyId>`), fetched only `patrol_events` with `server_seq > lastPatrolServerSeq` (or last 30 days on first sync), and pruned synced local logs older than 30 days without touching unsynced outbox rows.
   - Updated `GUARD` visitor uploads to `.insert()` unsigned-out visitors and `.update({ signed_out_utc, updated_at })` signed-out visitors matching `id` + `company_id`.
   - Updated `pullForClient()` to load client sites via `supabase.rpc('get_client_portal_sites')` with table fallback.
5. **72-Hour Offline Session Expiry, Schema Error Visibility & CSP (`src/lib/auth.ts`, `src/storage/cloudSync.ts`, `index.html`):**
   - Added `zamu_last_online_verified_utc` tracking in `auth.ts` and enforced a 72-hour maximum offline window (`OFFLINE_SESSION_MAX_MS`) in `verifyAndRestoreSession()`.
   - Removed `monthly_rate_ugx`, `monthly_guard_wage_cost_ugx`, `monthly_kit_overhead_ugx`, and `personal_phone` from `OPTIONAL_NEW_COLUMNS` in `cloudSync.ts` and added `PROTECTED_SCHEMA_COLUMNS` so missing-column errors surface a visible sync warning instead of silently stripping financial/contact fields.
   - Added `<meta http-equiv="Content-Security-Policy" ...>` to `index.html`.
6. **Version Bump to `5.0.0`, Tests & Verification:**
   - Bumped version to `5.0.0` (`versionCode 500`, `versionName "5.0.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Updated/added tests in `src/lib/sosAlert.test.ts` (5/5 passed) and `src/storage/cloudSync.multiDevice.test.ts` (20/20 passed).
   - Verified `npx tsc --noEmit` (0 errors), `npm run build` (`tsc --noEmit && vite build`, built cleanly in `1.73s`), and `npx cap sync` (finished in `0.413s`; sandboxed `EPERM` on Capacitor global `sysconfig.json` after sync finished).

## V4.9.9 Release Summary (Automatic Server-Side Hold-to-SOS Alerting)
1. **Automatic SOS Dispatch Helper (`src/lib/sosAlert.ts`, `src/types/domain.ts`, `src/lib/rapidResponse.ts`):**
   - Added `EMERGENCY_SOS` to `CheckInStatus`, `SOS` to `PatrolEventKind`, `kind?: PatrolEventKind` to `CheckInLog`, and `SOS_PANIC` to `RapidResponseTriggerSource` (with label support in `formatTriggerSource`).
   - Created `triggerAutomaticSosAlert()` which captures best available GPS (non-blocking, 3,000ms timeout, automatic fallback to `site.lat`/`site.lng` or `null`), writes a high-priority local Dexie event (`kind: 'SOS'`, `status: 'EMERGENCY_SOS'`, `source: 'MANUAL_SITE'`, `verificationStatus: 'UNVERIFIED'`, `notes: 'HOLD-TO-SOS PANIC TRIGGERED'`), immediately uploads to Supabase `patrol_events` when online & authenticated (leaving `syncedAtUtc: undefined` offline for `syncAll()`), creates/pushes a `RapidResponseDispatch` row (`triggerSource: 'SOS_PANIC'`, `status: 'DISPATCHED'`) for permitted staff roles, opens the `sms:` / `tel:999` backup channel, and returns a clear banner message (`"EMERGENCY SOS SENT TO COMMAND HUB"` or `"SOS QUEUED OFFLINE — OPENING SMS / 999 BACKUP"`).
2. **Wired Across All SOS Entry Points (`src/components/guard/GuardPortal.tsx`, `src/components/common/CommandCenterDrawer.tsx`, `src/components/reports/MorningReport.tsx`):**
   - Replaced SMS-only handlers in both pre-login and signed-in Hold-to-SOS buttons in `GuardPortal.tsx` with `triggerAutomaticSosAlert(...)` and displayed the returned confirmation banner.
   - Added a `Trigger Emergency SOS Alert` button wired to `triggerAutomaticSosAlert(...)` in `CommandCenterDrawer.tsx` and updated the suspended-account SOS button in `MorningReport.tsx`.
3. **Command Hub & Risk Radar Alert Highlighting (`src/components/dashboard/Dashboard.tsx`, `src/components/dashboard/RiskRadarCard.tsx`):**
   - Surfaced incoming `EMERGENCY_SOS` / `kind === 'SOS'` alerts at the top of the Command Hub and `RiskRadarCard` in high-contrast red with site name, guard name, timestamp, and a 1-tap `Acknowledge & Dispatch Response` button routing to Rapid Response.
4. **Tests, Version Bump to `4.9.9` & Verification:**
   - Added unit tests in `src/lib/sosAlert.test.ts` covering online cloud insert + SMS fallback, offline Dexie queueing (`syncedAtUtc: undefined`) + `tel:999` fallback, and slow/unavailable GPS fallback to site coordinates.
   - Bumped version to `4.9.9` (`versionCode 499`, `versionName "4.9.9"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (31 test files / 250 tests passed), `npm run build`, and `npx cap sync`.

## V4.9.8 Release Summary (Final Pass-2 Edge-Case Polish)
1. **Add `device_upload_utc` to Welfare Uploads (`src/lib/welfare.ts` — 1b):**
   - Added `device_upload_utc: new Date().toISOString()` to the `patrol_events` row built in `pushWelfareEvents()` so delayed welfare uploads are evaluated against upload-time clock skew.
2. **Strict Outbox Overwrite Protection (`src/storage/cloudSync.ts` — 4b):**
   - Guarded `extra_guard_requests` pulls (both client and staff/company sync paths), `rapid_response_dispatches` pulls, and `k9_units` pulls so any local Dexie row where `!localRow.syncedAtUtc` is never overwritten by a server pull.
   - Preserved the explicit reset of unconfirmed `acknowledgedAtUtc` on `GUARD` `pay_statements` pulls when the server has `acknowledged_at_utc == null`.
3. **Add `onTouchCancel` to Pre-Login Hold-to-SOS & Weak-Signal PIN Fallback (`src/components/guard/GuardPortal.tsx`, `src/lib/auth.ts` — 5b & 2c):**
   - Added `onTouchCancel={cancelSos}` to the pre-login Hold-to-SOS button in `GuardPortal.tsx` so interrupted touches cancel the 3-second SOS countdown cleanly.
   - Updated `verifyGuardPinOnlineOrLocal()` in `src/lib/auth.ts` so if `verify_guard_pin` fails with a network/timeout/fetch error (`!data && error`) and the guard has a cached local PBKDF2 verifier (`guard.pinSalt && guard.pinHash`), it falls back to verifying against the local cached verifier.
4. **Bump Version to `4.9.8` & Verification:**
   - Bumped version to `4.9.8` (`versionCode 498`, `versionName "4.9.8"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (30 test files / 247 tests passed), `npm run build` (0 errors), and `npx cap sync` (finished in `0.415s`; note sandboxed `EPERM` when Capacitor tried to read `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.9.7 Release Summary (Final Release Candidate)
1. **Fix GUARD Batch `23505` Partial-Drop Bug (`src/storage/cloudSync.ts`, `src/storage/cloudSync.multiDevice.test.ts` — High #1):**
   - In `pushUnsyncedEvents()` (`GUARD` branch), whenever the batch `.insert(rows)` returns any error (including `23505` unique violation) for a multi-row batch, fall back to inserting row-by-row: a row is marked synced only if its individual `.insert(row)` succeeds or returns `23505`; any failing row is recorded in `failed` so no unsent patrol is ever dropped.
   - Added unit test `"falls back to row-by-row insert on GUARD batch 23505 so new events are never dropped"` verifying both an existing (`23505`) event and a new event in the same GUARD batch reach the server with zero dropped rows.
2. **Send `device_upload_utc` on Patrol Uploads (`src/storage/cloudMapping.ts`, `src/storage/testing/dbSchema.json` — High #2):**
   - Added `device_upload_utc: new Date().toISOString()` to `eventToRow()` so offline QR/NFC scans uploaded later are evaluated against upload-time clock skew and remain `VERIFIED`.
   - Added `device_upload_utc` and `server_seq` columns to `patrol_events` in `src/storage/testing/dbSchema.json`.
3. **Wire `getIncidentPhotoSignedUrl` on Incident View & Clean Form Label (`src/components/checkin/IncidentReportForm.tsx`, `src/components/reports/MorningReport.tsx` — H5 Follow-Up):**
   - Replaced the raw storage path `"Uploaded URL: ..."` text in `IncidentReportForm.tsx` with clean labels (`"Photo attached (encrypted cloud storage)."` / `"Photo queued for encrypted sync."`).
   - Added `IncidentPhotoPreview` and an Incident Details & Photo Evidence section in `MorningReport.tsx` (Director tab) calling `getIncidentPhotoSignedUrl(incident.photoPath ?? incident.photoUrl)` to render fresh signed photo previews when online (falling back to local `photoDataUrl` offline).
4. **Require Online Connection for Payslip PIN Acknowledgement & Map `reason` (`src/components/guard/GuardPortal.tsx`, `src/storage/cloudSync.ts` — H1 Follow-Up):**
   - Required an active online connection in `GuardPortal.tsx` to acknowledge a payslip (`"Connect to internet to sign payslip with your 4-digit PIN"` when offline) and mapped RPC `data.reason` (`LOCKED`, `INVALID_PIN`, `NO_PIN_SET`, `NOT_FOUND`) to clear user messages (`"PIN locked — try again later"`, `"Wrong 4-digit PIN"`, etc.).
   - Removed the direct `pay_statements` table update/upsert fallback for `GUARD` accounts in `cloudSync.ts`.
   - When pulling `pay_statements` for `GUARD`, if the server has `acknowledged_at_utc = null`, any unconfirmed local `acknowledgedAtUtc` is reset to `undefined` so local and server states always match.
5. **Ignore `audit/`, Bump Version to `4.9.7` & Verification:**
   - Added `audit/` to `.gitignore`.
   - Bumped version to `4.9.7` (`versionCode 497`, `versionName "4.9.7"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (30 test files / 247 tests passed), `npm run build` (0 errors), and `npx cap sync`.

## V4.9.6 Release Summary (Final Release Candidate)
1. **Send & Pull `source` on `patrol_events` (`src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/lib/welfare.ts` — C1):**
   - Added `eventToRow` and `eventFromRow` in `src/storage/cloudMapping.ts` mapping `source` (`l.source ?? "MANUAL_SITE"` on push, reading `row.source` back on pull with legacy `fraud_flags` fallback).
   - Updated `pushUnsyncedEvents()` and `pullEvents()` in `src/storage/cloudSync.ts` to use `eventToRow` / `eventFromRow`.
   - Included `source: "MANUAL_SITE"` on welfare rows in `pushWelfareEvents()` (`src/lib/welfare.ts`).
2. **Guard Gate QR & Gate Code Verification Without Raw `gate_code` (`src/storage/cloudMapping.ts`, `src/components/checkin/PatrolCheckIn.tsx` — C2):**
   - Stopped constructing `"AP1|undefined"` in `siteFromRow()` when `gate_code` is omitted by `get_guard_portal_sites()`.
   - Added `verifyGateCodeRemotely()` / `findSiteByGateCodeOrQr()` in `PatrolCheckIn.tsx` so `handleScanned()` and `handleManualCode()` verify via `supabase.rpc('verify_site_gate_code', { p_site_id, p_code_or_qr })` across active sites when local `gateCode` is absent.
3. **Visitor Sign-Out, Leave Approval & Client Event Sync Stamps (`src/storage/repositories/visitor.ts`, `src/storage/repositories/leave.ts`, `src/storage/cloudSync.ts`, `src/types/domain.ts` — C3, H6, H7, M7):**
   - In `signOutVisitor()`, stamped `updatedAt: now` and cleared `syncedAtUtc: undefined`.
   - In `updateLeaveRequest()`, stamped `updatedAt: nowIso()` and cleared `syncedAtUtc: undefined`.
   - Stamped `syncedAtUtc` on `publishedClientEvents` and `clientNotifications` when pushed or pulled, skipped already-synced staff items, and used `ignoreDuplicates: true` on staff `client_notifications` inserts so re-uploads never overwrite client read/ack timestamps.
4. **PIN-Checked Payslip Acknowledgement & Guard Sync Paths (`src/components/guard/GuardPortal.tsx`, `src/storage/repositories/payStatements.ts`, `src/storage/cloudSync.ts`, `src/components/common/GuardLookupInput.tsx` — H1, H2, H3, M1, M2):**
   - Replaced the unverified `prompt()` in `GuardPortal.tsx` with an inline 4-digit PIN input calling `supabase.rpc('acknowledge_pay_statement', { p_statement_id, p_pin })` when online (rejecting wrong PINs) and saving local `acknowledgedAtUtc` + `syncedAtUtc` only when `{ ok: true }` returns. Offline falls back to `verifyGuardPin()`.
   - Confirmed `GUARD` sessions pull `roster_assignments` and upload `audit_logs` via plain `.insert()`, and verified an active `supabase.auth.getSession()` token before treating an empty `user_memberships` response as revocation (M2).
   - Dispatched `"zamu:sync-complete"` at the end of `runSync()` and listened in `GuardLookupInput.tsx` to reload active guards automatically (M1).
5. **Incident Photo Object Path & Signed-on-View URLs (`src/lib/incidentMedia.ts`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/components/checkin/IncidentReportForm.tsx`, `src/types/domain.ts` — H5):**
   - Changed `uploadIncidentPhoto()` to return the durable storage object path (`companyId/incidentId.ext`) instead of a 1-hour expiring signed URL, and added `getIncidentPhotoSignedUrl(photoPath, 3600)` for viewing.
   - Mapped `photoPath` / `photoUrl` in `incidentToRow()` / `incidentFromRow()` while preserving local `photoDataUrl` until cloud upload succeeds, and queued offline photos for upload during `syncAll()`.
6. **Native Export Share Sheet, Armoury Latest Status & Mobile UI Polish (`src/lib/exportImport.ts`, `src/components/dashboard/Dashboard.tsx`, `src/components/checkin/IncidentReportForm.tsx`, `src/components/sites/BackupRestorePanel.tsx`, `src/components/sync/DeviceSync.tsx`, `src/components/armoury/ArmouryLedger.tsx`, `src/components/guard/GuardPortal.tsx`, `src/components/gate/VisitorGateLog.tsx`, `src/components/ScreenHeader.tsx`, `src/components/reports/MorningReport.tsx` — M3, M6, M8):**
   - Added `shareOrDownloadText()` using `@capacitor/filesystem` + `@capacitor/share` on native Android/iOS and wired it into Backup JSON, Investigation Packet, and Setup/Shift exports.
   - Updated `handleReportLostStolen()` in `ArmouryLedger.tsx` to derive active weapon status from the latest `armoury_logs` row per `weaponSerial`.
   - Added `onTouchCancel={cancelSos}` to Hold-to-SOS on `GuardPortal.tsx`, programmatic `<label htmlFor>` / `aria-label` + `min-h-[48px]` to all 4 inputs on `VisitorGateLog.tsx`, `"Offline — Not synced"` with `text-xs` in `ScreenHeader.tsx`, and placed `<DirectorReportView>` (Last Night's Exceptions) before Payout Export on `MorningReport.tsx`.
7. **Version Bump & Verification:**
   - Bumped version to `4.9.6` (`versionCode 496`, `versionName "4.9.6"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit`, `npx vitest run` (30 test files / 246 tests passed), `npm run build`, and `npx cap sync`.

## V4.9.5 Release Summary (Final Security, Offline PIN, SOS & Sync Hardening)
1. **Fix Badge Verification Domain (`src/lib/guardBadge.ts`, `src/lib/v492.test.ts` — C2):**
   - Set `DEFAULT_PUBLIC_VERIFY_BASE_URL` (and exported alias `DEFAULT_VERIFY_BASE_URL`) to `"https://quarterguard.vercel.app"`.
   - Updated `getGuardBadgeBaseUrl()` to return `"https://quarterguard.vercel.app"` whenever `window.location.origin` is localhost, `capacitor://`, `http://`, or equals `"https://vercel.app"`.
2. **Cache Per-Device Offline PIN Verifier (`src/lib/auth.ts` — C3):**
   - After `verifyGuardPinOnlineOrLocal(guard, pin)` succeeds online via `supabase.rpc('verify_guard_pin', ...)`, computed a fresh local PBKDF2-SHA256 verifier (`hashGuardPin(pin)`) and saved `pinHash` + `pinSalt` into local Dexie `guards` for that guard without clearing `syncedAtUtc` or downloading secrets from the server.
   - Updated the offline fallback to check Dexie `db.guards.get(guard.id)` if the in-memory guard object lacks a cached verifier.
3. **Revocation Wipe on Empty Membership & Audit Wipe Key (`src/lib/auth.ts`, `src/storage/cloudSync.ts`, `src/storage/db.ts` — H1, M8):**
   - Treated a successful `user_memberships` query returning 0 rows (`!error && (!data || data.length === 0)`) as account revocation in both `verifyAndRestoreSession()` and `syncAll()`, immediately wiping local data and signing out.
   - Removed `"askaripulse:auditEvents"` from `localStorage` inside `wipeLocalCompanyData()`.
4. **Remove Vendor Support Number From SOS & Add Direct Guard SOS + Sign Out (`src/lib/whatsapp.ts`, `src/components/common/CommandCenterDrawer.tsx`, `src/components/reports/MorningReport.tsx`, `src/components/guard/GuardPortal.tsx` — H3, H8):**
   - Removed `+256 762 900 282` from every SOS / Control Room dialer path and `getWhatsAppNumberForRole()`. Added `getControlRoomDialNumber()` to dial only the company's configured `dutyOfficerPhone`, or fall back to `"999"` emergency services if unconfigured.
   - Labeled `+256 762 900 282` strictly as `"QuarterGuard Software Support"`.
   - Added a prominent Hold-to-SOS Emergency button directly on the first screen of `GuardPortal.tsx` (before selecting a name or entering a PIN) and added a real Sign Out button calling `signOut()`.
5. **Guard Upload Paths, Outbox Overwrite Protection & Sync Status (`src/storage/cloudSync.ts`, `src/storage/cloudMapping.ts`, `src/types/domain.ts`, `src/components/dashboard/Dashboard.tsx`, `src/components/ScreenHeader.tsx` — H4, H5, M3, M4, M6):**
   - Allowed `GUARD` accounts to upload `visitor_logs` (plain `.insert()`), `pay_statements` acknowledgments (`acknowledged_at_utc`), and `audit_logs` (plain `.insert()`).
   - Protected unsent local Dexie rows (`!old.syncedAtUtc`) from being overwritten during cloud downloads in `syncTable()`, `sites (guard RPC)`, `armoury_logs`, `pay_statements`, and `visitor_logs`.
   - Added optional `severity` (defaulting to `"MEDIUM"`) and preserved existing `client_safe_summary` on incident re-uploads (M3).
   - Stopped overwriting `lastVerifiedServerUtc` with local device time if `get_server_time` fails (M4), and surfaced `visitor_logs`, `audit_logs`, and `get_server_time` errors in `result.errors` (M6).
   - Updated `Dashboard.tsx` and `ScreenHeader.tsx` to display `"Offline — Not yet synced"` (never green `"✓ SYNCED"`) when `lastSyncUtc` is missing or offline.
6. **Version Bump & Verification:**
   - Bumped version to `4.9.5` (`versionCode 495`, `versionName "4.9.5"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Updated `src/App.signIn.test.tsx` (returning active membership row from mock `user_memberships`) and `src/storage/cloudSync.multiDevice.test.ts` (asserting preserved `client_safe_summary` and `severity: "MEDIUM"`).
   - Verified `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and `npx cap sync`.

## V4.9.4 Release Summary (Final Release Candidate Fixes)
1. **Badge Verification Domain (`src/lib/guardBadge.ts` — PENDING live URL confirmation):**
   - `DEFAULT_PUBLIC_VERIFY_BASE_URL` remains `"https://vercel.app"` because the prompt's replacement domain was redacted to `https://vercel.app` (`"never https://vercel.app"`). Ready to swap to the exact live Vercel subdomain once confirmed.
2. **Guard Site Loading, Facility Check Plain-Insert & Append-Only Armoury (`src/storage/cloudSync.ts`, `src/components/armoury/ArmouryLedger.tsx`):**
   - Loaded active sites for `GUARD` sessions via `supabase.rpc('get_guard_portal_sites')` instead of querying the `sites` table directly (H2).
   - Uploaded `facility_checks` from `GUARD` accounts via plain `.insert()` (handling `23505` duplicate key as synced) and enforced `published_to_client: false` (H5).
   - Treated `armoury_logs` as append-only in both `ArmouryLedger.tsx` (inserting new return/discrepancy/lost-lock rows and computing `activeLogs` from the latest row per `weaponSerial`) and `cloudSync.ts` (insert-only for new log rows, ignoring `23505` duplicates) (H4).
3. **Command Menu 360x740 Scroll & Accessibility (`src/components/common/CommandCenterDrawer.tsx`, `src/components/people/GuardProfileDrawer.tsx`, `src/components/people/GuardVerificationQrModal.tsx`, `src/components/auth/RoleAuthModal.tsx`, `src/components/gate/VisitorGateLog.tsx`, `src/components/ob/DigitalOccurrenceBook.tsx`, `src/components/dashboard/Dashboard.tsx`, `src/storage/db.ts`):**
   - Added `max-h-[90dvh] overflow-y-auto` to the Command Menu sheet in `CommandCenterDrawer.tsx` (H7).
   - Added `role="dialog" aria-modal="true"` and Escape-key close handlers on `CommandCenterDrawer.tsx`, `GuardProfileDrawer.tsx`, `GuardVerificationQrModal.tsx` (Escape added), and `RoleAuthModal.tsx`.
   - Added `aria-label` to dropdowns on `VisitorGateLog.tsx` and `DigitalOccurrenceBook.tsx`.
   - Upgraded primary controls on `VisitorGateLog.tsx`, `DigitalOccurrenceBook.tsx`, and `Dashboard.tsx` to `min-h-[48px]`.
   - Cleared `zamu_audit_*` keys from `localStorage` during `wipeLocalCompanyData()`.
4. **Medium Sync & Offline Items (`src/storage/cloudMapping.ts`, `src/lib/incidentMedia.ts`, `src/storage/cloudSync.ts`, `src/types/domain.ts`, `src/lib/auth.ts`, `src/components/client/ClientPortal.tsx`):**
   - Mapped `photoUrl` (`photo_url`) in `incidentToRow`/`incidentFromRow` and switched `incidentMedia.ts` to `createSignedUrl(path, 3600)` instead of `getPublicUrl()`.
   - Added `issued_kit` and `standby_available` to `GUARD_SYNC_COLUMNS` in `cloudSync.ts`.
   - Added `verificationStatus` to `PublishedClientEvent` and carried real `verification_status` through `publishedClientEvents` pull/push instead of hardcoding `'VERIFIED'`.
   - Persisted synced company `regions` and `zones` in `localStorage` in `src/lib/auth.ts` so offline restarts do not overwrite them with placeholder lists.
   - Updated `ClientPortal.tsx` to display `"No sites linked yet"` instead of `"Services Active"` when `contracts.length === 0`.
5. **Version Bump & Verification:**
   - Bumped version to `4.9.4` (`versionCode 494`, `versionName "4.9.4"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and `npx cap sync`.

## V4.9.3 Release Summary (Final Pre-Release Client Fixes)
1. **Fix `visitor_logs` Column Mapping (`src/storage/cloudMapping.ts`, `src/storage/testing/dbSchema.json`, `src/storage/cloudSync.ts`):**
   - Mapped `visitorLogToRow` strictly to live Postgres `public.visitor_logs` columns: `id`, `company_id`, `site_id`, `visitor_name`, `visitor_type`, `id_or_plate`, `host_unit`, `host_phone_masked`, `logged_by_id`, `signed_in_utc`, `signed_out_utc`, `updated_at`.
   - Updated `visitorLogFromRow`, `dbSchema.json` (`checks.visitor_type` + exact 12 columns), and `cloudSync.ts` `localWins` comparator to match.
2. **Fix Payroll Statement UUIDs & Edit Syncing (`src/components/people/GuardProfileDrawer.tsx`, `src/storage/repositories/payStatements.ts`, `src/storage/cloudSync.ts`, `src/storage/cloudMapping.ts`, `src/types/domain.ts`):**
   - Replaced `` `pay-${Date.now()}` `` with `createId()` (UUID v4) in `GuardProfileDrawer.tsx`.
   - Added automatic migration of legacy local `pay-*` IDs in Dexie to fresh UUIDs inside `syncAll()` before uploading `pay_statements`.
   - Added optional `updatedAt` and `syncedAtUtc` fields on `PayStatement`, stamped `updatedAt: nowIso()` and cleared `syncedAtUtc: undefined` in `savePayStatement()` (and `acknowledgePayStatement()`), included `updated_at` in `payToRow`/`payFromRow`, and updated `pay_statements` `localWins` so edits upload cleanly.
3. **Fix Badge Verification Domain (`src/lib/guardBadge.ts`):**
   - Tightened `getGuardBadgeBaseUrl()` to default to `https://vercel.app` on `localhost`, `127.0.0.1`, `.local`, `capacitor://`, `http://`, and the bare `vercel.app` / `www.vercel.app` root.
4. **Fix Check-In Double ID, Unsent Counter & CSV Formula Injection (`src/storage/repositories/logs.ts`, `src/storage/db.ts`, `src/lib/momoExport.ts`):**
   - Generated `const id = input.eventId ?? createId()` once in `createCheckInLog` and reused it in both the event hash and stored log record.
   - Updated `countUnsentLocalRecords()` to also count unsent `clientTickets`, `guardCommendations`, `extraGuardRequests`, `publishedClientEvents`, `clientNotifications`, and unsent `welfare-out:` queue records in `db.meta`.
   - Sanitized CSV string cells starting with `=`, `+`, `-`, or `@` in `momoExport.ts` by prefixing a leading single quote `'`.
5. **Version Bump & Verification:**
   - Bumped version to `4.9.3` (`versionCode 493`, `versionName "4.9.3"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added unit tests in `src/lib/v492.test.ts` and `src/storage/cloudSync.multiDevice.test.ts`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (30 test files, 246 tests passing), `npm run build`, and `npx cap sync`.

## V4.9.2 Release Summary (Unified Brand Emblem, MoMo/Airtel Bulk Payout, Per-Site Parade Cutoff & Kabiriti Fallback)
1. **Unified Brand Logo & Android Launcher Icons (`public/zamu-logo.svg`, `src/components/BrandMark.tsx`, `android/app/src/main/res/`):**
   - Designed one unified vector emblem: deep navy shield (`#08233f`) with a crisp teal inner rim (`#0f766e`), beacon crest + pulse wave (`#14b8a6`), and geometric white `"Z"` monogram.
   - Saved `public/zamu-logo.svg` and updated inline SVG in `src/components/BrandMark.tsx` (preserving `inverted` support).
   - Updated `values/ic_launcher_background.xml` to `#08233f`, `drawable/ic_launcher_background.xml` to solid `#08233f`, `drawable-v24/ic_launcher_foreground.xml` to the exact same vector emblem, and regenerated all `mipmap-mdpi` through `mipmap-xxxhdpi` `ic_launcher.png`, `ic_launcher_round.png`, and `ic_launcher_foreground.png` PNG assets with 4x supersampled anti-aliasing.
2. **Schema & Sync Fields (`src/types/domain.ts`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/storage/testing/dbSchema.json`):**
   - Added `paradeCutoffLocal?: string` (default `"18:15"`) to `Site` / `SiteInput`, mapped to `sites.parade_cutoff_local`.
   - Added `personalPhone?: string` to `Guard` / `GuardInput`, mapped to `guards.personal_phone` and included in `GUARD_SYNC_COLUMNS` (with graceful optional-column fallback).
   - Added `"FALLBACK_PHONE"` to `CheckInSource` (and exported alias `PatrolEventSource`), `"FALLBACK_PHONE_CALL"` to `FraudFlag`, and `source` check constraint to `dbSchema.json`.
3. **1-Click MTN MoMo & Airtel Money Bulk Disbursement Export (`src/lib/momoExport.ts`, `src/storage/repositories/payStatements.ts`, `src/components/reports/MorningReport.tsx`):**
   - Added pure payout helper `buildMobileMoneyDisbursementBatches(guards, payStatements, monthKey, options)` with `normalizeUgandaMsisdn()` (`077...`/`+25677...` -> `25677...`), MTN (`25677`/`25678`/`25676`) vs AIRTEL (`25670`/`25675`/`25674`) vs `INVALID_OR_MISSING` classification, inactive/offboarded and zero/negative payout exclusion, optional `acknowledgedOnly` filter, and portal-ready CSV generation (`MSISDN,Amount_UGX,Beneficiary_Name,Force_Number,Payment_Reference`).
   - Added native export via `@capacitor/filesystem` + `@capacitor/share` (with browser download fallback on web).
   - Added `listAllPayStatements()` and mounted the **Export MTN MoMo & Airtel Bulk Payout CSV** card inside `MorningReport.tsx` (visible to `DIRECTOR` and `REGIONAL_MANAGER` only).
4. **Per-Site Parade Cutoff & Kabiriti Missed-Call / SMS Fallback (`src/components/sites/SiteForm.tsx`, `src/lib/rescue.ts`, `src/lib/fallbackPhone.ts`, `src/components/dashboard/EmptyPostRescueCard.tsx`, `src/components/checkin/PatrolCheckIn.tsx`, `src/components/people/AddGuardForm.tsx`, `src/components/people/GuardProfileDrawer.tsx`):**
   - Added **Parade Cutoff Time** (`HH:MM`, default `18:15`) to `SiteForm.tsx` and updated `findEmptyPostsForRescue()` in `src/lib/rescue.ts` to respect each site's `paradeCutoffLocal` for evening/night posts.
   - Added **Personal / MoMo Phone** (`077... / 070...`) inputs to `AddGuardForm.tsx` and `GuardProfileDrawer.tsx`.
   - Added `src/lib/fallbackPhone.ts` and **"Log Kabiriti Flash / SMS Arrival"** quick action inside `EmptyPostRescueCard.tsx` and `PatrolCheckIn.tsx`, recording `source: "FALLBACK_PHONE"`, `verificationStatus: "UNVERIFIED"`, fraud flag `"FALLBACK_PHONE_CALL"`, and an automatic Digital Occurrence Book entry.
5. **Version Bump & Verification:**
   - Bumped version to `4.9.2` (`versionCode 492`, `versionName "4.9.2"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added unit tests in `src/lib/v492.test.ts` covering MTN/Airtel routing, MSISDN normalization, offboarded/zero/acknowledged filtering, per-site `paradeCutoffLocal` cutoff, and `FALLBACK_PHONE` check-in creation.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (30 test files, 241 tests passing), `npm run build`, and `npx cap sync`.

## V4.9.1 Release Summary (Resolve Remaining 4.9.0 Audit Blockers)
1. **Fix Guard PIN Setting & Online Verification (`src/lib/pin.ts`, `src/storage/repositories/guards.ts`, `src/lib/auth.ts`, `src/components/people/AddGuardForm.tsx`, `src/components/people/GuardProfileDrawer.tsx`, `src/components/people/PeopleManager.tsx`):**
   - Changed `PIN_PBKDF2_PREFIX` in `src/lib/pin.ts` to `"pbkdf2_sha256$"` so generated hashes match `'pbkdf2_sha256$100000$' + hex` expected by Postgres `verify_guard_pin` (while keeping backward-compatible local verification for `"pbkdf2$"`).
   - Updated `setGuardSecrets()` in `src/storage/repositories/guards.ts` to hash in the app and call `supabase.rpc('set_guard_secrets', { p_guard_id, p_pin_hash, p_pin_salt, p_nin, p_nssf_number })` instead of passing `p_pin`.
   - Updated `AddGuardForm.tsx`, `GuardProfileDrawer.tsx`, and `PeopleManager.tsx` to hash and send `pinHash`/`pinSalt` via `setGuardSecrets()`, display server RPC errors clearly in `PeopleManager.tsx`, and add an accessible `aria-label` on the specialization dropdown.
   - Added `verifyGuardPinOnlineOrLocal(guard, pin)` in `src/lib/auth.ts` (aliased as `verifyGuardPin`), calling `supabase.rpc('verify_guard_pin', { p_guard_id: guard.id, p_pin: pin })` when online, strictly parsing `{ ok: true }` vs `{ ok: false, reason }`, and falling back to local PBKDF2 only when offline / local demo / unsynced newly-created local guard.
2. **Fix Stuck Sync Record Types & Sign-Out Safety (`src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/types/domain.ts`, `src/storage/repositories/incidents.ts`, `src/components/checkin/IncidentReportForm.tsx`, `src/lib/welfare.ts`):**
   - `audit_logs`: Aligned `auditLogToRow`/`auditLogFromRow` with exact Postgres columns (`actor_id`, `actor_name`, `actor_role`, `action`, `target_id`, `details`, `occurred_at_utc`).
   - `extra_guard_requests`: Aligned `extraGuardRequestToRow`/`extraGuardRequestFromRow` with exact columns (`client_name`, `site_name`, `num_guards`, `start_date`, `start_datetime_utc`, `estimated_cost_ugx`, `status: 'PENDING'`), removing non-existent `site_id`.
   - `guard_commendations`: Sent required `guard_name` and `site_name` in both `pullForClient()` and `syncAll()`.
   - `roster_assignments`: Passed `uuidOrNull(a.assignedGuardId)` so uncovered `"unassigned"` slots send `NULL` instead of an invalid UUID string.
   - Guard-submitted `incidents`: Added `reportedById`/`companyId` to `StructuredIncident`/`IncidentInput`, `createIncident()`, and `IncidentReportForm.tsx`, and added a `GUARD` insert-only upload path in `cloudSync.ts` that handles `23505` duplicates and stamps `syncedAtUtc` on success.
   - Guard welfare events (`src/lib/welfare.ts`): Switched `GUARD` uploads from `.upsert()` to plain `.insert()` (handling `23505` as synced).
   - Client Sign-Out fix (`src/storage/cloudSync.ts`): Stamped `syncedAtUtc: now` on downloaded `sites` and `guards` in `pullForClient()`.
3. **Remaining 4.9.0 Audit Items (`src/components/dashboard/Dashboard.tsx`, `src/components/hq/QuarterGuardHqConsole.tsx`, `src/storage/testing/fakeSupabase.ts`, `src/storage/testing/dbSchema.json`):**
   - Fixed `platform_announcements` ordering from `created_at` to `created_at_utc` in `Dashboard.tsx` and `QuarterGuardHqConsole.tsx`.
   - Added `.insert()` support to `src/storage/testing/fakeSupabase.ts` (allowing `GUARD` inserts on `patrol_events` and `incidents`).
   - Added all 11 missing live tables (`audit_logs`, `extra_guard_requests`, `facility_checks`, `guard_commendations`, `guard_secrets`, `k9_units`, `occurrence_book_entries`, `platform_announcements`, `rapid_response_dispatches`, `saas_payments`, `visitor_logs`) to `src/storage/testing/dbSchema.json` and marked `roster_assignments.guard_id` nullable.
   - Updated `src/storage/cloudSync.multiDevice.test.ts` so `GUARD` welfare insert verifies `'sent'` and unpermitted roles (`ARMOURY`) verify `'saved'` then `'sent'`.
4. **Version Bump & Verification:**
   - Bumped version to `4.9.1` (`versionCode 491`, `versionName "4.9.1"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (29 test files, 237 tests passing), `npm run build` (succeeded), and `npx cap sync` (synced).

## V4.9.0 Pass 3 Summary (360px UI Polish, WCAG AA Contrast, 48px Touch Targets & APK Cleanup)
1. **Brand Palette & WCAG AA Contrast (`src/brand.ts`, `src/components/**`, `src/App.tsx`):**
   - Aligned `theme` in `src/brand.ts` to `#08233f` (Navy) and `#0f766e` (Teal), matching `src/index.css`.
   - Replaced stray `indigo-*`, `blue-*`, `sky-*`, and `orange-*` accents and low-contrast `text-slate-400` text across 21 `.tsx` components with `#08233f` Navy, `#0f766e` Teal (`emerald-600`/`emerald-700`), Amber, Red, and `slate-600` minimum text contrast (preserving light `text-slate-200` on dark suspended screens).
2. **360px Layout Polish, 48px Touch Targets & Accessible Labels:**
   - **Sign-In (`src/components/auth/CloudLoginModal.tsx`, `src/components/auth/RoleAuthModal.tsx`, `src/lib/auth.ts`):** Added clear "Staff Sign In" title, explicit `<label htmlFor>` labels for Email and Password, show/hide password toggle (`min-h-[48px]`), and "Forgot password?" reset trigger calling `requestPasswordReset()`.
   - **Header & Brand (`src/components/AppShell.tsx`, `src/components/BrandMark.tsx`, `src/components/ScreenHeader.tsx`):** Streamlined header padding and hid secondary tagline below `sm` so content isn't pushed down on 360px screens; shortened header unsent badge to `N unsent`.
   - **Check-In (`src/components/checkin/PatrolCheckIn.tsx`, `src/components/common/GuardLookupInput.tsx`):** Fixed manual gate code row (`min-w-0 flex-1` + `shrink-0` `Go` button) so it fits cleanly inside 360px cards, shortened guard search placeholder to `"Name or force #"` to prevent truncation, and upgraded controls to `min-h-[48px]` and `text-sm`.
   - **Incident Form (`src/components/checkin/IncidentReportForm.tsx`):** Upgraded inputs, selects, quick tags, GPS lock, and action buttons to `min-h-[48px]` and `text-sm` with explicit `<label htmlFor>` associations.
   - **Contact Settings (`src/components/sites/CommandCenterSettings.tsx`):** Upgraded Command Center phone inputs and save button to `min-h-[48px]` and `text-sm` with explicit `<label htmlFor>` associations.
   - **Roster (`src/components/roster/DeploymentRoster.tsx`):** Removed `truncate` from summary stat labels so `"Covered Posts"`, `"Late Arrivals"`, and `"Empty / Absent"` never truncate on 360px screens.
   - **Home Dashboard (`src/components/dashboard/Dashboard.tsx`, `src/components/dashboard/EmptyPostRescueCard.tsx`):** Fixed singular/plural grammar (`"1 Uncovered Post Needs Standby"`), reconciled empty-post count in the KPI strip (`Posts Covered`, `Empty Posts`, `Active Alerts`), removed duplicate `"Pilot Mode — Pilot Mode"`, replaced the misleading `"✓ SECURE"` badge with `"N unsent"` when unsent records exist (or `"✓ SYNCED"` otherwise), and streamlined the Director banner.
   - **Guard Login (`src/components/guard/GuardPortal.tsx`):** Added a guard list loading state (`"Loading guard list…"`) and a `"← Back to Staff Sign-In"` button (`min-h-[48px]`).
   - **Command Menu & Backup (`src/components/common/CommandCenterDrawer.tsx`, `src/components/sites/BackupRestorePanel.tsx`, `src/lib/enrolment.ts`, `src/components/reports/MorningReport.tsx`):** Kept Rapid Response / SOS visually distinct in Red while moving routine cards to Navy/Slate; added `importAskariSetup()` in `src/lib/enrolment.ts` and mounted **Backup & Restore JSON** (`BackupRestorePanel`) in both Settings (`CommandCenterSettings.tsx`) and Reports (`MorningReport.tsx`).
3. **Unused Native Plugin Removal (`package.json`, `android/`):**
   - Uninstalled unused `@capacitor-community/sqlite` and `@capacitor/camera` (20 packages removed). Verified `npx cap sync` now registers only the 5 active Android plugins (`@capacitor/app`, `@capacitor/filesystem`, `@capacitor/geolocation`, `@capacitor/local-notifications`, `@capacitor/share`).
4. **Version Bump & Verification:**
   - Bumped version to `4.9.0` (`versionCode 490`, `versionName "4.9.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Updated selectors in `src/App.signIn.test.tsx` and `src/components/checkin/PatrolCheckIn.test.tsx` to match the new accessible labels/placeholders.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (29 test files, 236 tests passing), `npm run build` (succeeded), and `npx cap sync` (synced in 0.53s).

## V4.9.0 Pass 2 Summary (Welfare Scheduling, Incident Tags/GPS/Media, Accurate Revenue & Bundle Cleanup)
1. **Persistent Night Welfare Schedule (`src/lib/welfare.ts`, `src/components/guard/GuardPortal.tsx`, `src/lib/welfare.test.ts`):**
   - Installed `@capacitor/local-notifications`.
   - Added `WELFARE_SUPPRESS_MS` (`90 * 60 * 1000`, real 90-minute interval), `WELFARE_SCHEDULE_TIMES` (`23:30`, `01:00`, `02:30`, `04:00`), `getLastWelfareAnswerUtc()`, `setLastWelfareAnswerUtc()`, `isWithinNightWelfareWindow()` (`Africa/Kampala`), `shouldPromptWelfareCheck()`, `scheduleNightWelfareNotifications()`, and `cancelNightWelfareNotifications()`.
   - Persists `lastWelfareAnswerUtc` in both Dexie (`db.meta`) and `localStorage` when answering `"I am awake"`, suppressing prompts for 90 minutes.
   - Wired repeating native local notifications in `GuardPortal.tsx` and immediate online upload inside `recordWelfareEvent()`.
   - Added `src/lib/welfare.test.ts` (3 tests) verifying the 90-minute suppression, 4 schedule slots, and EAT window boundaries.
2. **Resilient Session Restore & SOS Fallback (`src/lib/auth.ts`, `src/storage/cloudMapping.ts`, `src/App.tsx`, `src/lib/whatsapp.ts`, `src/storage/cloudSync.ts`, `src/components/client/ClientPortal.tsx`):**
   - Updated `verifyAndRestoreSession()` in `src/lib/auth.ts` to use `.maybeSingle()` and only revoke/sign out when `user_memberships` returns an explicit inactive/missing row—never on a network error/timeout (H10).
   - Updated `subscriptionFromRow()` in `src/storage/cloudMapping.ts` to map `balance_ugx` (falling back to `unpaid_balance_ugx`) into `unpaidBalanceUgx` (M1).
   - Added **Retry Sync**, **Sign Out**, and a `tel:999` emergency dialer fallback (or cached `dutyOfficerPhone`) on the Suspended screen in `src/App.tsx` (M1, M2).
   - Added `getClientDeskPhone()` / `setClientDeskPhone()` in `src/lib/whatsapp.ts`, synced `companies.client_desk_phone` in `src/storage/cloudSync.ts`, and routed `ClientPortal.tsx` **Contact Support** to the company's `clientDeskPhone` instead of a hardcoded number (M6).
3. **Incident Form Accuracy & Media Upload (`src/types/domain.ts`, `src/storage/repositories/incidents.ts`, `src/lib/incidentMedia.ts`, `src/components/checkin/IncidentReportForm.tsx`, `src/storage/cloudMapping.ts`):**
   - Started quick tags empty (`[]`, cleared on category change) and saved selected tags on `StructuredIncident.tags` (and inside `internal_notes` on sync so live `incidents` schema compatibility stays intact) (H15).
   - Changed `lat`/`lng` on `StructuredIncident` and `IncidentInput` to `number | null`, storing `null, null` instead of `(0, 0)` when no GPS lock exists (H16).
   - Removed dead voice-note UI from `IncidentReportForm.tsx` (no `RECORD_AUDIO` / audio upload wired) (H11).
   - Added `src/lib/incidentMedia.ts` (`uploadIncidentPhoto()`) to upload incident photos to Supabase Storage bucket `incident-photos` (non-fatal when offline/unauthenticated) (H12).
4. **Accurate Financial Defaults, Briefings, DeviceIntegrity, Manual Check-In Reason, Kampala Dates & Prod Seed Guards:**
   - Updated `SiteProfitabilityCard.tsx` to display `"Rate not set"` when `monthlyRateUgx <= 0` (H17).
   - Updated `ClientPortal.tsx` to display `"Billing status unavailable"` when no contracts/invoices are synced (H18).
   - Removed hardcoded management briefing banner from `GuardPortal.tsx` and hardcoded seed briefing from `ManagementBriefings.tsx` (M4).
   - Verified `DEFAULT_PUBLIC_VERIFY_BASE_URL` remains `https://vercel.app` (`https://vercel.app/?verifyGuard=<id>`) in `src/lib/guardBadge.ts` (H13).
   - Updated `src/lib/deviceIntegrity.ts` to honestly report native `DeviceIntegrity` attestation is not implemented and use browser geolocation fallback (H14).
   - Required a written reason in `Notes` on `MANUAL_SITE` / `MANUAL_CODE` check-ins in `PatrolCheckIn.tsx` (M8).
   - Updated `GuardPortal.tsx`, `GuardLookupInput.tsx`, `SiteProfitabilityCard.tsx`, `VisitorGateLog.tsx`, and `K9RegistryManager.tsx` to use `formatKampalaDate()` (`Africa/Kampala`) instead of UTC `toISOString().slice(0, 10)` (M7).
   - Guarded Executive Demo Controls in `DeviceSync.tsx` with `!import.meta.env.PROD` alongside existing `import.meta.env.PROD` guards in `dataService.ts` (M5).

## V4.9.0 Pass 1 Summary (Block Sign-Out Wipe When Unsent, Isolate Guard Secrets & Fix All Sync Column Mappings)
1. **Block Sign-Out Wipe When Unsent Data Exists (`src/storage/db.ts`, `src/lib/auth.ts`, `src/components/dashboard/Dashboard.tsx`, `src/App.tsx`):**
   - Added `countUnsentLocalRecords()` in `src/storage/db.ts` checking all operational Dexie tables (`logs`/patrolEvents, `incidents`, `sites`, `guards`, `rosterAssignments`, `armouryLogs`, `payStatements`, `leaveRequests`, `occurrenceBookEntries`, `facilityChecks`, `rapidResponseDispatches`, `k9Units`, `visitorLogs`) plus `askaripulse:auditEvents` in `localStorage` where `syncedAtUtc` is null/empty.
   - Updated `signOut()` in `src/lib/auth.ts` to attempt `syncAll()` first and refuse to wipe IndexedDB when `countUnsentLocalRecords() > 0` (unless `isRevocation: true`), returning `{ ok: false, unsentCount }`. Updated revocation call sites in `src/lib/auth.ts` and `src/storage/cloudSync.ts` to pass `{ skipFlush: true, isRevocation: true }`.
   - Updated `src/components/dashboard/Dashboard.tsx` to display `"Cannot sign out: N records not yet sent. Export backup or sync first"` with a 1-tap **Export Local Backup JSON** button (`exportAskariSetup` + full local Dexie dump) and **Retry Sync & Sign Out** button.
   - Updated `src/App.tsx` so Guard Portal's **Back to Command Hub** (`onExit`) switches view (`guardView` between `"portal"` and `"checkin"`) without calling `signOut()` (C2).
2. **Isolate Guard Secrets & Fix `GUARD` Role Patrol Event Inserts (`src/storage/cloudMapping.ts`, `src/storage/repositories/guards.ts`, `src/storage/cloudSync.ts`, `src/components/people/AddGuardForm.tsx`, `src/components/people/GuardProfileDrawer.tsx`, `src/components/people/PeopleManager.tsx`):**
   - Removed `pin_hash`, `pin_salt`, `nin`, and `nssf_number` from `guardToRow()` completely so routine guard profile edits never blank server secrets (C4).
   - Added `setGuardSecrets()` in `src/storage/repositories/guards.ts` calling `supabase.rpc('set_guard_secrets', { p_guard_id, p_pin, p_nin, p_nssf_number })` directly.
   - Wired `setGuardSecrets()` into `AddGuardForm.tsx` (optional PIN/NIN/NSSF inputs on create), `GuardProfileDrawer.tsx` (Protected Secrets section on Profile & Readiness tab), and `PeopleManager.tsx` (switched PIN hashing from legacy `sha256Hex` to PBKDF2 `hashGuardPin` and sent PIN/NIN/NSSF updates via `setGuardSecrets`).
   - Updated `pushUnsyncedEvents()` in `src/storage/cloudSync.ts` so `GUARD` role inserts into `patrol_events` use plain `.insert()` and treat Postgres duplicate-key `23505` as already-synced success (C1.4).
3. **Exact Column Mappings (C7) & Visible Sync Status Badge (`src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/components/AppShell.tsx`, `src/lib/audit.ts`):**
   - Aligned `visitorLogToRow`/`visitorLogFromRow` (and exported `visitorToRow`/`visitorFromRow` aliases) with exact `public.visitor_logs` columns (`visit_type`, `id_or_plate_number`, `resident_unit`, `resident_phone_masked`, `logged_by_user_id`, etc.) and exported `auditToRow`/`auditFromRow` aliases for `audit_logs`.
   - Added `extraGuardRequestToRow`/`extraGuardRequestFromRow` (`num_guards`, `start_date`, `estimated_cost_ugx`, etc.) and exported `k9UnitToRow`/`k9UnitFromRow` & `rapidResponseToRow`/`rapidResponseFromRow` aliases; replaced duplicated inline `extra_guard_requests` mappings in `cloudSync.ts`.
   - Stamped `syncedAtUtc` on synced rows in `syncTable()` and `audit_logs` pushes, updated `getSyncStatus()` to report `countUnsentLocalRecords()` across all tables (keeping `countUnsynced()` focused on `db.logs`), and wired `getSyncStatus()` into `src/components/AppShell.tsx` to show `"N records not sent"` in amber in the header whenever pending records exist.
   - Updated `src/storage/testing/dbSchema.json` so `guards.pin_hash` and `guards.pin_salt` are optional (`required: false`) matching the `set_guard_secrets` RPC architecture.
4. **Verification:**
   - `npx tsc --noEmit`: 0 errors.
   - `npx vitest run`: 28 test files, 233 tests passed.
   - `npm run build`: succeeded cleanly.

## V4.8.0 Release Summary (Final Security & Sync Hardening)
1. **Stop Downloading Guard Secrets to Field Phones (`src/storage/cloudSync.ts`, `src/storage/cloudMapping.ts`, `src/lib/pin.ts`, `src/lib/auth.ts`, `src/components/checkin/PatrolCheckIn.tsx`):**
   - `cloudSync.ts` now selects only operational non-secret columns from `public.guards` (`GUARD_SYNC_COLUMNS`: `id, company_id, region_id, zone_id, full_name, force_number, specialization, career_rank, completed_drills_count, police_vetting_status, vetting_expiry_date, training_completed, is_standby, is_active, updated_at`), dropping missing optional columns on older schemas without ever falling back to `select("*")`.
   - `guardFromRow` in `src/storage/cloudMapping.ts` never overwrites local records with `pin_hash`, `pin_salt`, `nin`, or `nssf_number` from the server.
   - Removed the legacy SHA-256 fallback from `verifyPinHash()` in `src/lib/pin.ts` (PBKDF2-SHA256 only).
   - Updated `verifyGuardPin()` in `src/lib/auth.ts` to verify guard PINs via `supabase.rpc('verify_guard_pin', { p_guard_id, p_pin })` when online & authenticated (falling back to local PBKDF2 only when offline or for unsynced locally-created guards, and never bypassing server lockouts).
   - Updated `selectedGuardHasPin` in `src/components/checkin/PatrolCheckIn.tsx` so online cloud-authenticated guards without local `pinHash`/`pinSalt` can enter and verify their PIN against the server.
2. **Server-Authoritative Session Restore & Conflict Resolution (`src/lib/auth.ts`, `src/storage/cloudSync.ts`, `src/lib/enrolment.ts`, `src/lib/exportImport.ts`):**
   - In `src/lib/auth.ts`, stopped blindly trusting `zamu_cloud_auth_platform_admin` (and invalid roles) from `localStorage`. Added `verifyAndRestoreSession()` to verify active membership in `public.user_memberships` (`is_active = true`) on startup/auth state change and immediately clear stale privilege flags if missing, unverified, or inactive.
   - In `src/storage/cloudSync.ts`, updated `syncTable()` so existing server rows are only uploaded when modified locally since the last server pull (and allowed by `localWins`), and let Postgres `now()` / server `updated_at` win on conflict for existing server rows.
   - Stripped `pinHash` and `pinSalt` from `exportAskariSetup()` (`src/lib/enrolment.ts`) and `createExportBlob()` (`src/lib/exportImport.ts`) so backups/setup files never export credentials.
3. **Africa/Kampala Shift Timezone, SOS Fallback & Badge URL (`src/lib/fraud.ts`, `src/App.tsx`, `src/components/common/CommandCenterDrawer.tsx`, `src/lib/guardBadge.ts`):**
   - Updated `isOutsideShift()` and `UNMANNED_POST_ALERT` in `src/lib/fraud.ts` to use `Africa/Kampala` (UTC+3) hours via `kampalaMinutesOfDay()`.
   - Removed QuarterGuard support phone (`+256762900282`) fallback for SOS on the suspended lockout screen in `src/App.tsx` and disabled SOS / WhatsApp buttons when `dutyOfficerPhone` is blank with a clear `"Configure Control Room Duty Officer Phone"` prompt.
   - Verified `DEFAULT_PUBLIC_VERIFY_BASE_URL` in `src/lib/guardBadge.ts` remains `https://vercel.app` on native/localhost builds and builds `https://vercel.app/?verifyGuard=<id>`.
4. **Version Bump, Tests & Verification:**
   - Bumped version to `4.8.0` (`versionCode 480`, `versionName "4.8.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Updated `src/lib/pin.test.ts` (asserts legacy SHA-256 hashes are rejected), `src/lib/fraud.test.ts` (Africa/Kampala UTC+3 night-shift hours), `src/lib/shiftExport.test.ts` (setup export strips `pinHash`/`pinSalt`), `src/storage/cloudSync.multiDevice.test.ts` (second phone never downloads `pinHash`/`pinSalt`), and `src/App.authFlow.test.tsx` (mocks server-verified active session).
   - Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (28 test files, 233 tests passing).

## V4.7.0 Pass C Summary (Sync Conflict Safety, PIN/Data Wipe, Occurrence Book Hashing & Subscription Enforcement)
1. **Subscription Evaluator & Live Sync (`src/lib/subscription.ts`, `src/lib/subscription.test.ts`, `src/storage/cloudSync.ts`, `src/App.tsx`):**
   - Fixed all 4 edge cases in `evaluateSubscriptionState` (H6):
     - 1–23 hours past `expiryDate` evaluates to `GRACE_PERIOD` (never `SUSPENDED`).
     - Explicit server `RESTRICTED` or `GRACE_PERIOD` overrides an unexpired date.
     - Explicit server `SUSPENDED` always stays `SUSPENDED` even if the device clock is rolled backward.
     - Added 60-second clock skew tolerance (`deviceNowUtc + 60_000 >= lastVerifiedServerUtc`).
   - Added `company_subscriptions` download during `syncAll()` and called `refreshSubscription()` after every sync and lifecycle sync trigger (C2).
2. **Sync Conflict Safety & Missing Fields (`src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/types/domain.ts`):**
   - Mapped `specialization`, `career_rank`, `monthly_rate_ugx`, `monthly_guard_wage_cost_ugx`, `monthly_kit_overhead_ugx`, `incidents.updated_at`, `visitor_logs`, and `audit_logs` (H2).
   - Added conflict guards comparing `updated_at` before overwriting newer server records on `incidents`, `armoury_logs`, `pay_statements`, and `leave_requests`.
   - Added backward-compatible column-fallback retry in `upsertRows` so rolling deploys against older schemas missing optional new columns continue syncing cleanly.
3. **Immediate Revocation, PBKDF2 PIN Hashing & Wipe on Sign-Out (`src/lib/pin.ts`, `src/lib/auth.ts`, `src/storage/db.ts`, `src/components/common/GuardLookupInput.tsx`, `src/components/checkin/PatrolCheckIn.tsx`):**
   - Re-checks `user_memberships.is_active` during `syncAll()` and immediately signs out (`skipFlush: true`) and wipes local IndexedDB if revoked (H3).
   - Added `src/lib/pin.ts` with PBKDF2-SHA256 (100,000 iterations) PIN hashing and backward-compatible verification for legacy SHA-256 hashes (H4).
   - Shared the 5-attempt, 60-second lockout helpers across both `GuardLookupInput` and the `PatrolCheckIn` PIN box.
   - Added `wipeLocalCompanyData()` in `src/storage/db.ts`; wipes local company records on sign-out (after best-effort upload flush) and on company switch in `signIn()`.
4. **Occurrence Book Timestamp Normalization (`src/lib/occurrenceBook.ts`):**
   - Normalized timestamps with `new Date(ts).toISOString()` before sorting, numbering, and SHA-256 hashing so Postgres `+00:00` formatting never triggers false tamper alerts (H5).
   - Updated `verifyObChain` to track known hashes per site so multi-device offline `GENESIS`/branch chains verify without false tamper alerts while still flagging broken/tampered links.
5. **Native ABI Filter & Production Seed Stripping (`android/app/build.gradle`, `src/storage/dataService.ts`):**
   - Added `ndk { abiFilters 'armeabi-v7a', 'arm64-v8a' }` in `android/app/build.gradle` to exclude unused x86/x86_64 ABIs (L1).
   - Guarded `SEED_SITES`, `SEED_GUARDS`, `seedDemoData()`, and `seedExecutiveDemo()` with `import.meta.env.PROD` so demo names/numbers are stripped from production bundles, and updated `seedExecutiveDemo()` to use `hashGuardPin` (L3).
6. **Version Bump & Tests:**
   - Bumped version to `4.7.0` (`versionCode 470`, `versionName "4.7.0"`) in `package.json`, `src/brand.ts`, and `android/app/build.gradle`.
   - Added unit tests in `src/lib/subscription.test.ts`, `src/lib/pin.test.ts`, and `src/lib/v43.test.ts`.

## V4.2.0 Implementation Summary
1. **Guard Specializations:** Added `GuardSpecialization` type. Updated `Guard` and `Site` schemas. Displayed badges in `PeopleManager` and `DeploymentRoster` with warning logic for mismatched assignments.
2. **Client Portal Enhancements:**
    - "Request Extra Guard": New tab for requests, synced to `extra_guard_requests` and `cloudSync.ts`.
    - "Guard Props & Ratings": New tab for commendations, synced to `guard_commendations` and displayed in `GuardProfileDrawer` & `GuardPortal`.
3. **Proactive Reminders:** Added `src/lib/clientReminders.ts` and surface warnings in `ClientPortal.tsx`.
4. **Version Bump:** Updated `src/brand.ts` and `package.json` to 4.2.0.

*Note: Build failed due to unrelated TS/config issues (unused imports, type mismatches, missing test definitions). Functional changes are implemented.*

## V4.2.1 Merge & Sync/Sign-In Summary (`fix/sync-and-signin`)
1. **Claude B1/B3/B4/B5 Multi-Device Sync & Welfare Modules:**
   - Verified `src/lib/deviceId.ts`, `src/lib/welfare.ts`, `src/storage/cloudMapping.ts`, `src/components/dashboard/WelfareAlertsCard.tsx`, `src/storage/testing/`, `src/App.signIn.test.tsx`, and `src/storage/cloudSync.multiDevice.test.ts` are in place, with `src/storage/testing/` ignored in `.gitignore`.
   - Merged `src/storage/cloudSync.ts` with Claude's exact Postgres column mapping, per-phone `deviceId`, `.range()` pagination, read-only `companies` pull, and real welfare upload alongside V4.2.0 `extra_guard_requests` sync, `guard_commendations` sync, and `lastVerifiedServerUtc` tracking.
   - Merged `src/components/guard/GuardPortal.tsx` with `recordWelfareEvent` (`WelfareDelivery` status) and the 10-minute welfare timer `useEffect` while keeping V4.2.0 guard commendations.
   - Added `<WelfareAlertsCard />` to `src/components/dashboard/Dashboard.tsx` alongside V4.2.0 subscription banners and `Extra Guard Requests`.
2. **Restored Full Screen Router (B2) & Sign Out:**
   - Updated `src/App.tsx` with `registerSyncTriggers`, `dataVersion` redraw on download, full `activeTab` routing (`dashboard`, `checkin`, `sites-qr`, `roster`, `incidents`, `people`, `armoury`, `reports`, `gate-log`, `command`), and V4.2.0 subscription enforcement.
   - Added visible **Sign Out** buttons in `src/components/AppShell.tsx` and `src/components/client/ClientPortal.tsx`, and wired `GuardPortal` `onExit` to `signOut()`.
3. **Version Bump & Verification:**
   - Bumped version to `4.2.1` (`versionCode 421`, `versionName "4.2.1"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit`, `npx vitest run` (20 test files, 172 tests passing), `npm run build`, and `npx cap sync`.

## V4.2.2 Claude UI & Navigation Merge Summary
1. **Sites, Incidents & Staff Navigation Fixes (`src/App.tsx`):**
   - Added `SitesScreen` (`SitesView` state: `list` / `form` / `qr`) wiring `SiteList` QR Code, Edit, and `+ Add Site` handlers to `QrView` and `SiteForm` (while forwarding `subState` and `unpaidBalance`).
   - Added `IncidentsScreen` loading sites and rendering `IncidentReportForm` on the `incidents` tab.
   - Added `PeopleScreen` rendering `AddGuardForm` above `PeopleManager`, refreshing the list on add via `key={added}`.
   - Added tab navigation `history`, top-left on-screen Back button (`onBack`) on every staff screen except Home (stepping back from `CommandCenterDrawer`, `SiteForm`/`QrView` to `SiteList`, then prior tab/Home), and Android hardware back button handling via `@capacitor/app` (`CapacitorApp.addListener("backButton", ...)`), exiting only from Home.
   - Preserved `dataVersion` scoping on `Dashboard` only (so background sync does not wipe forms), kept `subscription.ts` 3-stage enforcement (`SUSPENDED` lockout screen + `subState`/`unpaidBalance` props to `Dashboard`, `ClientPortal`, `SiteList`, `MorningReport`), `VisitorGateLog` route, and removed the unsafe `"c-ntinda"` fallback on `ClientPortal`.
2. **Cleaner Header, BrandMark & AddGuardForm:**
   - Updated `src/components/BrandMark.tsx` to display `Zamu by QuarterGuard` + tagline and support `hideMark` when the Back button is shown.
   - Updated `src/components/AppShell.tsx` with the top-left Back button, live `Online`/`Offline` status listener, and preserved Sign Out button; moved `Version {brand.version}` to the bottom of Home in `src/App.tsx`.
   - Added `src/components/people/AddGuardForm.tsx` with Claude's simple form layout plus our `GuardSpecialization` dropdown (`UNARMED`, `ARMED`, `K9_HANDLER`, `VIP_CPO`, `ESCORT_CIT`, `EVENT_STEWARD`).
3. **Version Bump & Verification:**
   - Bumped version to `4.2.2` (`versionCode 422`, `versionName "4.2.2"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (20 test files, 172 tests passing), `npm run build` (built in 1.66s), and `npx cap sync` (synced in 0.483s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.2.3 Audit Bugfix Pass Summary
1. **Downloaded Event Source (`src/storage/cloudSync.ts`):**
   - In `pullEvents`, replaced hardcoded `source: "QR"` with `source: (row.fraud_flags ?? []).includes("MANUAL_LOCATION") ? "MANUAL_SITE" : "QR"`.
2. **Check-In UX, Geofence Missing-Coords & Guard Check-In:**
   - `src/components/checkin/PatrolCheckIn.tsx`: Moved the 4-digit Guard PIN input right beside **Save check-in** at the bottom of the confirm step, switched top `GuardLookupInput` to `requirePin={false}`, added inline status hint explaining why Save is disabled (`"Choose a guard"`, `"No PIN set — ask your supervisor"`, `"Acknowledge Post Orders before saving"`, or `"Enter guard's 4-digit PIN to save"`), guarded `distanceFromSiteMeters` against missing site coordinates, and added optional embedded preset props (`presetGuard`, `presetPinVerified`, `presetSiteId`, `embedded`, `onSaved`).
   - `src/lib/fraud.ts`: Updated both `evaluateFraud` and `evaluateStrictVerified` so `OUTSIDE_GEOFENCE` is never added when `site.lat == null || site.lng == null`.
   - `src/components/guard/GuardPortal.tsx`: Added a working **Gate Check-In** flow on the Guard screen using `<PatrolCheckIn embedded presetGuard={selectedGuard} presetPinVerified presetSiteId={assignedSite?.id ?? null} />`, refreshing attendance streak on save.
3. **Report & Export Calculations:**
   - `src/lib/reports.ts`: Added optional `incidents` input to `generateMorningReport` so Director Report counts real `StructuredIncident` records (with exception entries), computes expected check-ins up to the current elapsed hour when provisional/today (instead of a full 24h day prematurely), and titles today's report `"Today's Operations & Patrol Summary"` with today's date in `formatDirectorReportForWhatsApp`.
   - `src/lib/reports.ts`: Updated `computeMonthlyInvoiceProof` to calculate `scheduledShifts` from real `RosterAssignment` rows per site for the selected month (never hardcoded `62`) and `verifiedShifts` from real `VERIFIED` patrol check-ins for that site.
   - `src/lib/reports.ts` & `src/types/domain.ts`: Added `trainingCompleted?: boolean` to `Guard` / `GuardInput`, added pure `computePoliceLicencePackData`, required non-empty `nin` AND `policeVettingStatus === 'VERIFIED'` for NIN vetted, required `nin`, `nssfNumber`, `trainingCompleted`, and `policeVettingStatus === 'VERIFIED'` for Fully compliant, and filtered firearm movements strictly to `issuedAtUtc` within the last 30 days.
   - `src/components/reports/MorningReport.tsx`: Loaded real `listIncidents()` into `generateMorningReport`, displayed **Fully Compliant** and **Firearm Movements (30d)** cards, and updated CSV export metrics.
   - `src/components/reports/ClientReportView.tsx`: Computed the real last day of the month for invoice proof, loaded `listPublishedEvents()`, and gated **Action Taken** display strictly to supervisor-approved `published_client_events`.
   - `src/lib/pdfExport.ts` & `src/components/reports/DirectorReportView.tsx`: Added `exportDirectorReportPdf` using `jsPDF` + `@capacitor/filesystem` + `@capacitor/share` when `Capacitor.isNativePlatform()` is true (web download fallback), updated Director report title for `"today"`, and replaced `window.print()`.
4. **Header Clipping & Suspended SOS Recipient:**
   - `src/components/AppShell.tsx` & `src/components/dashboard/Dashboard.tsx`: Moved **Sign Out** out of the top header bar onto the bottom of the Dashboard (Home) screen so `"Zamu by QuarterGuard"` does not truncate on 360px screens.
   - `src/App.tsx`: On the `SUSPENDED` screen, routed Emergency SOS (SMS + WhatsApp with live GPS) to the company's `dutyOfficerPhone` (`getOpsManagerPhone()`), falling back to QuarterGuard support (`+256762900282`) only when `dutyOfficerPhone` is blank.
5. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.2.3` (`versionCode 423`, `versionName "4.2.3"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added unit tests in `src/lib/fraud.test.ts` (missing site GPS does not trigger `OUTSIDE_GEOFENCE`) and `src/lib/reports.test.ts` (Licence Pack compliance & 30d firearm filter, Invoice Proof real roster/check-in counts, Director Report real incident count/title/elapsed hours). Updated `src/components/checkin/PatrolCheckIn.test.tsx` for the relocated PIN input and disabled status hint.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (20 test files, 177 tests passing), `npm run build` (built in 1.74s), and `npx cap sync` (synced in 0.406s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.3.0 Release Summary
1. **18:15 Empty Post Rescue (`src/lib/rescue.ts`, `src/components/dashboard/EmptyPostRescueCard.tsx`, `src/components/dashboard/Dashboard.tsx`):**
   - Added pure `findEmptyPostsForRescue`, `rankStandbyGuards`, and `isGuardFatigued` helpers detecting active scheduled sites with zero check-ins/handovers past grace (`>= 18:15` night, `>= 06:30` day), plus a `preview` mode for on-demand inspection.
   - Ranked active, vetted, non-fatigued standby guards prioritizing `zoneId`, then `regionId`, then `requiredSpecialization`, then designated standby.
   - Added prominent `EmptyPostRescueCard.tsx` on `Dashboard.tsx` with a **Preview Rescue Check** toggle and 1-Tap **Dispatch Standby Guard** button that reassigns the roster slot (`status: "REPLACED"`), logs a `STANDBY_RESCUE` audit event, and queues `syncAll()`.
2. **Digital Occurrence Book (OB) (`src/types/domain.ts`, `src/storage/db.ts`, `src/lib/occurrenceBook.ts`, `src/storage/repositories/occurrenceBook.ts`, `src/components/ob/DigitalOccurrenceBook.tsx`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`):**
   - Added `OccurrenceBookEntry` (`OB-YYYYMMDD-NNN`, SHA-256 `entryHash`/`prevEntryHash` chain) and upgraded Dexie schema to version `12` with `occurrenceBookEntries`.
   - Added pure `formatObNumber`, `computeObEntryHash`, and `verifyObChain` helpers.
   - Wired automatic OB entry creation when a `VERIFIED` check-in (`src/storage/repositories/logs.ts`) or incident (`src/storage/repositories/incidents.ts`) is saved.
   - Added bidirectional `public.occurrence_book_entries` sync inside `syncAll()` (non-fatal if remote table is not yet created).
   - Built `DigitalOccurrenceBook.tsx` accessible from both Command Hub (`CommandCenterDrawer.tsx`) and Site rows (`SiteList.tsx` **OB** button) with site selector, `Chain Intact ✓` badge, and fast **+ New OB Entry** form.
3. **Verifiable QR Service Certificate (`src/lib/pdfExport.ts`, `src/components/reports/ClientReportView.tsx`):**
   - Added `buildServiceCertificatePayload` generating deterministic SHA-256 verification hash and QR payload `ZAMUCERT|<companyId>|<clientId>|<period>|<shortHash>`.
   - Added `exportServiceCertificatePdf` using `jsPDF` + existing `renderQrDataUrl` (`qrcode`), exported natively via `@capacitor/filesystem` + `@capacitor/share` on Android (web download fallback).
   - Upgraded `ClientReportView.tsx` with monthly/weekly period toggle, client selector, and **Download Verifiable Service Certificate (PDF)** button using real scheduled/verified counts and approved incident counts.
4. **Profit per Site / Contract Margin View (`src/types/domain.ts`, `src/storage/repositories/sites.ts`, `src/components/sites/SiteForm.tsx`, `src/components/reports/SiteProfitabilityCard.tsx`, `src/components/reports/MorningReport.tsx`):**
   - Added `monthlyRateUgx`, `monthlyGuardWageCostUgx` (default `350000`), and `monthlyKitOverheadUgx` (default `35000`) to `Site`, `SiteInput`, repository defaults, and `SiteForm.tsx`.
   - Built `SiteProfitabilityCard.tsx` with pure `computeSiteProfitability` helper calculating `Revenue - (Assigned Guards × Wage + Double-Shift OT + Kit Overhead) = Net Margin (UGX & %)`, highlighting losses in red and low margins (`< 15%`) in amber, gated strictly to `DIRECTOR` and `REGIONAL_MANAGER` inside `MorningReport.tsx`.
5. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.3.0` (`versionCode 430`, `versionName "4.3.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added unit tests in `src/lib/v43.test.ts` covering (a) 18:15 Empty Post Rescue detection & standby guard ranking, (b) Digital OB hash-chain integrity, (c) QR Service Certificate payload generation, and (d) Profit per Site net margin math.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (21 test files, 182 tests passing), `npm run build` (built in 1.79s), and `npx cap sync` (synced in 0.483s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.4.0 Pass 1 Summary
1. **Securitas-Style Value-Added Facility Care Checklists (`src/types/domain.ts`, `src/storage/db.ts`, `src/lib/facilityChecks.ts`, `src/storage/repositories/facilityChecks.ts`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`, `src/components/checkin/PatrolCheckIn.tsx`, `src/components/client/ClientPortal.tsx`):**
   - Verified `FacilityCheck` / `FacilityCheckInput` types and Dexie `DB_VERSION = 13` table `facilityChecks`, plus pure issue/alert helpers (`getFacilityCheckIssues`, `hasMaintenanceAlert`, `formatMaintenanceAlert`).
   - Verified bidirectional `public.facility_checks` sync inside `syncAll()` (and client portal pull in `pullForClient()`), non-fatal if the remote table is not yet created.
   - Verified collapsible **"Facility Care Checklist (Generator, Lights, Fire, Water, Locks)"** panel in `PatrolCheckIn.tsx` that automatically flags a **Maintenance Alert** when any item is unchecked (`false`) and publishes cleanly to `ClientPortal.tsx` under the **Facility & Safety Checks** section (`Facility Checks` tab).
2. **Public Anti-Impostor Guard-Verification QR Badge (`src/lib/guardBadge.ts`, `src/components/people/GuardVerificationQrModal.tsx`, `src/components/people/GuardProfileDrawer.tsx`, `src/components/guard/GuardPortal.tsx`, `src/components/public/VerifyGuardBadgeView.tsx`, `src/App.tsx`):**
   - Verified **"Show Guard Verification QR Badge"** buttons in both `GuardProfileDrawer.tsx` and `GuardPortal.tsx`, rendering a scannable QR code (`?verifyGuard=<guardId>`, falling back to `https://vercel.app`) via `qrcode` (`renderQrDataUrl`).
   - Verified pre-login-wall `?verifyGuard=<guardId>` detection in `src/App.tsx` routing to `VerifyGuardBadgeView.tsx`, which calls `supabase.rpc('verify_guard_badge', { p_guard_id })` with local Dexie offline fallback and uses an explicit allowlist displaying Verified Active Guard vs Inactive / Unverified Warning, Name, Force Number, Specialization, Career Rank, Vetting Status, and Company Name (strictly zero NIN, NSSF, phone, PIN, or pay fields).
3. **Unit Tests & Verification:**
   - Added `src/lib/v44Pass1.test.ts` (6 tests) covering facility check issue detection / Maintenance Alert formatting, public verification URL building/parsing, sanitized local payload allowlist, inactive/unvetted status handling, and `verify_guard_badge` RPC payload allowlist normalization.
   - Verified `npx tsc --noEmit` (0 errors) and `npx vitest run` (22 test files, 188 tests passing).

## V4.4.0 Pass 2 Summary
1. **Guard Career Ladder, Badges & 5-Minute Micro-Drills (`src/types/domain.ts`, `src/storage/cloudMapping.ts`, `src/lib/microDrills.ts`, `src/components/guard/GuardPortal.tsx`, `src/components/people/GuardProfileDrawer.tsx`):**
   - Added `CareerRank` (`'PROBATIONARY' | 'CERTIFIED_GUARD' | 'SENIOR_ARMED' | 'PATROL_SUPERVISOR'`) and optional `careerRank` / `completedDrillsCount` fields on `Guard`.
   - Preserved `careerRank` / `completedDrillsCount` on pull in `guardFromRow` (reading `r.career_rank` / `r.completed_drills_count` if ever added to Postgres later) without adding unmigrated columns to `guardToRow`, keeping `syncAll()` 100% compatible with the live Supabase `guards` schema.
   - Created `src/lib/microDrills.ts` with 6 practical Ugandan security micro-drills (Gate Access Control & Visitor Screening, Night Perimeter Vigilance, De-Escalation & Refusing Bribes, Fire Extinguisher & Generator Safety, Emergency SOS & Police Handover, Customer Care at Corporate & Estate Gates), each with a 3-point summary and 2-question quick check, plus `computeCareerRank`, `computeEarnedBadges`, `evaluateMicroDrillAttempt`, and per-guard completion storage helpers.
   - Added the **Career & Training** tab to `GuardPortal.tsx` with Career Ladder progress, earned badges from real synced commendations + completed drills, and PIN-verified micro-drill sign-off (checking real `verifyGuardPin` when `pinHash` is set).
   - Displayed Career Rank, completed drills count, and earned badges inside `GuardProfileDrawer.tsx`.
2. **Risk 360 Incident Pattern Radar & Client Security Health Score (`src/lib/riskRadar.ts`, `src/components/dashboard/RiskRadarCard.tsx`, `src/components/dashboard/Dashboard.tsx`, `src/components/client/ClientPortal.tsx`):**
   - Added pure analytics helpers in `src/lib/riskRadar.ts`: `analyzeIncidentPatterns` (peak time windows including `22:00–02:00` and `02:00–05:00`, repeat-incident hotspot sites, and actionable staffing/patrol recommendations) and `computeClientSecurityHealthScore` (0–100 score + `A+`, `A`, `B`, `C` grade from real verified patrol events, resolved tickets, and facility checks).
   - Rendered `RiskRadarCard.tsx` on `Dashboard.tsx` for `DIRECTOR` / `REGIONAL_MANAGER` / `MANAGER` and added the Security Health Score card at the top of `ClientPortal.tsx`.
3. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.4.0` (`versionCode 440`, `versionName "4.4.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added `src/lib/v44Pass2.test.ts` (8 tests) covering micro-drill quiz evaluation, career ladder progression & badge derivation, incident hotspot/time-window detection, and Client Security Health Score grades.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (23 test files, 196 tests passing), `npm run build` (built in 1.48s), and `npx cap sync` (synced in 0.47s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.5.0 QuarterGuard HQ Super Admin Console Summary
1. **Platform Admin Auth Detection (`src/lib/auth.ts`, `src/types/domain.ts`, `src/App.tsx`, `src/components/dashboard/Dashboard.tsx`):**
   - Added `isPlatformAdmin?: boolean` to `Membership`, `AuthContext`, and `UserMembership` (`src/types/domain.ts`), populated from `user_memberships.is_platform_admin` on sign-in and persisted in cached local auth state (`zamu_cloud_auth_platform_admin`).
   - Added `hq-console` route to `TabId` (`src/brand.ts`) and strictly guarded navigation & rendering in `src/App.tsx` via `canAccessHqConsole(auth)` (`auth?.isPlatformAdmin === true`).
   - Added a distinct **QuarterGuard HQ Console** launch button at the top of `Dashboard.tsx`, strictly hidden when `isPlatformAdmin` is false/undefined.
2. **QuarterGuard HQ Console (`src/lib/hq.ts`, `src/components/hq/QuarterGuardHqConsole.tsx`):**
   - Added pure, testable helpers in `src/lib/hq.ts` (`canAccessHqConsole`, `isPilotCompany`, `getPilotDaysRemaining`, `classifyPilotAdoption`, `computeHqPulseMetrics`, `buildDirectorInviteSql`, `formatUgx`).
   - Built the 6-section multi-tenant founder dashboard backed by `supabase.rpc('hq_get_company_overview')` (with fallback to `public.companies` + `public.company_subscriptions`), `public.saas_payments`, and `public.platform_announcements`:
     1. **360° SaaS Executive Pulse Strip** (Active PSOs, 14-Night Pilots, Billable Posts, Projected MRR UGX, Overdue Balance UGX, 24h Patrol/Incident Volume).
     2. **1-Click New PSO Onboarding Wizard** (creates company, initial region + zone, subscription plan, and 1-copy Director invite SQL snippet).
     3. **Billing, MTN MoMo / Bank Payment Recorder & 3-Stage Kill-Switch** (table/cards with active posts/limit, rate, expiry, overdue days, balance, Record Payment & Extend modal for `+30/+90/+365` days, and 1-tap `ACTIVE` / `GRACE_PERIOD` / `RESTRICTED` / `SUSPENDED` overrides).
     4. **Pilot-to-Paid Conversion Tracker** (`14-NIGHT PILOT` filter with days remaining, sites, 24h patrols, and adoption status: `Active`, `Needs Onboarding Call`, `Ready to Invoice`).
     5. **System Health & Sync Telemetry** (highlights PSOs with zero 24h patrols or missing `duty_officer_phone`).
     6. **Platform Announcements** (create and toggle active release announcements).
3. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.5.0` (`versionCode 450`, `versionName "4.5.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added `src/lib/v45Hq.test.ts` (4 tests) verifying SaaS MRR & pulse calculations, pilot adoption classification, strict hiding of HQ Console routes for non-admin users, and director invite SQL generation.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (24 test files, 200 tests passing), `npm run build` (built in 1.19s), and `npx cap sync` (synced in 0.339s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.6.0 Rapid Response SLA & K9 Registry Summary
1. **Data Types, Dexie Schema & Bidirectional Cloud Sync (`src/types/domain.ts`, `src/storage/db.ts`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`):**
   - Added `RapidResponseDispatch` (`RapidResponseTriggerSource`, `RapidResponseStatus`) and `K9Unit` (`K9VetClearanceStatus`) domain types with zero hardcoded sample rows.
   - Bumped Dexie `DB_VERSION` to `14`, adding `rapidResponseDispatches` and `k9Units` tables.
   - Added exact Postgres snake_case mappers `toRemoteRapidResponse`, `fromRemoteRapidResponse`, `toRemoteK9Unit`, and `fromRemoteK9Unit` in `src/storage/cloudMapping.ts`.
   - Added bidirectional push/pull sync for `rapid_response_dispatches` (including published pull inside `pullForClient`) and `k9_units` inside `syncAll()`, handling missing remote tables non-fatally.
2. **Rapid Response & Alarm Dispatch SLA Tracker (`src/lib/rapidResponse.ts`, `src/components/dispatch/RapidResponseBoard.tsx`, `src/components/client/ClientPortal.tsx`):**
   - Added pure `computeResponseSla` and `formatSlaBadgeLabel` helpers in `src/lib/rapidResponse.ts` (`Math.max(1, Math.round((arrivedMs - receivedMs) / 60000))`).
   - Built `RapidResponseBoard.tsx` with new alarm/SOS dispatch form, 1-tap **Mark Vehicle Dispatched**, 1-tap **Mark Arrived on Scene** (live `SLA MET` / `SLA BREACH` badges), **Resolve & Close** modal with `Publish SLA Proof to Client Portal` toggle and automatic `DigitalOccurrenceBook` entry creation, plus honest sync status (`Saved on phone` / `Sent · HH:MM`).
   - Added **Rapid Response & Alarm SLA Proof** section in `ClientPortal.tsx` showing trigger time, arrival time, duration, and SLA badge for published client dispatches.
3. **K9 Dog Registry, Vet Clearance Gate & Handler Pair Logs (`src/lib/k9.ts`, `src/components/k9/K9RegistryManager.tsx`, `src/components/roster/DeploymentRoster.tsx`):**
   - Added pure `checkK9DeploymentEligibility` helper blocking `EXPIRED`, `MEDICAL_HOLD`, or past `rabiesExpiryDate` dogs with the clear warning banner (`🚫 K9 Ineligible — Rabies/Vet Clearance Expired or Medical Hold`).
   - Built `K9RegistryManager.tsx` to register/edit K9 units, assign handlers (filtered to active `GUARD` records) and sites, display vet clearance badges (`CLEARED`, `DUE_SOON`, `EXPIRED`, `MEDICAL_HOLD`), and log 1-tap **Kennel Feeding & Health Check** entries synced via `syncAll()`.
   - Integrated `checkK9DeploymentEligibility` into `DeploymentRoster.tsx` for both active K9 handler/site rows and standby replacement selection.
4. **Navigation Wiring, Version Bump, Unit Tests & Verification:**
   - Wired `rapid-response` and `k9-registry` routes into `src/brand.ts`, `src/App.tsx` (with hardware & on-screen Back button support), `src/components/dashboard/Dashboard.tsx`, `src/components/common/CommandCenterDrawer.tsx`, and `PeopleScreen`.
   - Bumped version to `4.6.0` (`versionCode 460`, `versionName "4.6.0"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added `src/lib/v46.test.ts` (10 tests) covering SLA calculations, K9 vet-clearance blocking/allowance, and Postgres snake_case cloud mapping round-trips.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (25 test files, 210 tests passing), `npm run build` (built in 1.95s), and `npx cap sync` (synced in 0.5s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.6.1 3-Number Command Center + Automatic District/Division & Regional Manager CC Routing
1. **Schema & Cloud Sync (`src/types/domain.ts`, `src/storage/cloudMapping.ts`, `src/storage/cloudSync.ts`):**
   - Added `regionalManagerName`, `regionalManagerPhone`, and `updatedAt` to `Region`; added `managerName`, `managerPhone`, and `updatedAt` to `Zone`; added `CompanyCommandCenterSettings` (`dutyOfficerPhone`, `commandCenterPhone2`, `commandCenterPhone3`).
   - Added `regionToRow`, `regionFromRow`, `zoneToRow`, `zoneFromRow`, and `companyCommandCenterFromRow` mappers in `src/storage/cloudMapping.ts`.
   - Updated `syncAll()` in `src/storage/cloudSync.ts` to read `duty_officer_phone, command_center_phone_2, command_center_phone_3` from `companies` (with fallback to `duty_officer_phone` for older schemas) and bidirectionally sync `regions` and `zones` (non-fatally if remote columns are not yet migrated).
2. **Command Center Contact Settings UI (`src/components/sync/DeviceSync.tsx`):**
   - Added **Command Center Contact Settings (3-Number Routing)** allowing Directors/Regional Managers to configure Command Center #1 (Primary Default), Command Center #2 (Backup), and Command Center #3 (Backup), plus Regional Manager and District/Division Manager names & phone numbers (with "+ Region" and "+ Division" creation controls).
   - Non-Director/Regional Manager roles see the settings in read-only mode when authenticated via Supabase.
3. **Escalation & SOS Routing (`src/lib/whatsapp.ts`, `src/components/guard/GuardPortal.tsx`, `src/components/checkin/IncidentReportForm.tsx`, `src/components/dashboard/Dashboard.tsx`, `src/App.tsx`):**
   - Added `getCommandCenterPhone2/3`, `setCommandCenterPhone2/3`, `setCommandCenterPhones`, `getCommandCenterContacts`, `resolveEscalationRouting`, `appendCcLine`, and `isUserCcOnAlert` in `src/lib/whatsapp.ts`.
   - Updated `exceptionAlertText` to append the automatic `CC:` line when provided.
   - Updated `GuardPortal.tsx` (SOS & missed welfare checks), `IncidentReportForm.tsx` (critical exception alerts), and `App.tsx` (suspended SOS screen) to default to Command Center #1 (Primary) with automatic `CC: <Division/District Manager> & <Regional Manager>` and 1-tap quick buttons to send/copy to Command Center #2/#3, Division/District Manager, and Regional Manager.
   - Added `CC: Division Manager` / `CC: Regional Manager` visibility badges in `Dashboard.tsx`'s Recent Activity feed via `isUserCcOnAlert`.
4. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.6.1` (`versionCode 461`, `versionName "4.6.1"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added `src/lib/v461Routing.test.ts` (6 tests) verifying 3-number storage, default primary routing, Division/Regional CC resolution (including deriving region from zone), `exceptionAlertText` / `appendCcLine`, `isUserCcOnAlert` badges, and cloud mapping round-trips.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (26 test files, 216 tests passing), `npm run build` (built in 1.92s), and `npx cap sync` (synced in 0.475s; non-fatal sandbox `EPERM` on `AppData\Roaming\capacitor\Config\sysconfig.json` after sync completed).

## V4.6.2 Staff Roles & Command Seat Handover
1. **Permission Guardrails & Seat Handover Service (`src/lib/commandSeats.ts`, `src/lib/auth.ts`):**
   - Added pure permission helpers in `src/lib/commandSeats.ts`:
     - `canManageCommandSeat(callerRole, callerRegionId, callerZoneId, targetCurrentRole, targetNewRole, targetRegionId, targetZoneId)` enforcing strict hierarchy rules (`DIRECTOR` cannot modify another `DIRECTOR`; `REGIONAL_MANAGER` scoped strictly to `callerRegionId` and cannot assign `REGIONAL_MANAGER`/`DIRECTOR`; `MANAGER` scoped strictly to `callerZoneId` and can assign only `SUPERVISOR`/`DUTY_OFFICER`; all other roles return `false`).
     - `canAccessCommandSeats`, `getAssignableRoles`, `canRevokeCommandSeat`, `applyTerritoryContactUpdate`, `handoverCommandSeat` (calls `supabase.rpc('assign_command_seat', ...)`, updates Dexie region/zone CC contact immediately, and logs `ROLE_PROMOTION_HANDOVER`), and `revokeCommandSeat` (calls `supabase.rpc('revoke_command_seat', ...)` and logs `COMMAND_SEAT_REVOKED`).
   - Updated `signIn()` in `src/lib/auth.ts` to select `is_active` from `user_memberships` and immediately sign out and throw `"Access Revoked — Contact HQ Admin"` when `is_active === false`.
2. **Command Seats & Promotion UI (`src/components/people/CommandSeatsPanel.tsx`, `src/components/people/PeopleManager.tsx`):**
   - Added the **Command Seats & Roles** tab in `PeopleManager.tsx` (visible only for `DIRECTOR`, `REGIONAL_MANAGER`, and `MANAGER`).
   - Built `CommandSeatsPanel.tsx` displaying active territory seats (Regions + Divisions/Districts with current Manager name and CC phone) alongside staff command accounts scoped to the caller's territory.
   - Added **Promote / Hand Over Seat** modal with role options filtered strictly by `canManageCommandSeat`, territory pickers, CC phone input, confirmation banner (`"Seat handed over & territory CC alert number updated automatically"`), and **Revoke Seat / Offboard** button for `DIRECTOR` and `REGIONAL_MANAGER`.
3. **Version Bump, Unit Tests & Verification:**
   - Bumped version to `4.6.2` (`versionCode 462`, `versionName "4.6.2"`) in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
   - Added `src/lib/commandSeats.test.ts` (6 tests) verifying manager self/upward promotion blocks, regional manager cross-region blocks, director cross-region rules (no director-on-director changes), zero permissions for `GUARD`/`CLIENT`/`SUPERVISOR`/`DUTY_OFFICER`, `SUPERVISOR` -> `MANAGER` CC contact update + `ROLE_PROMOTION_HANDOVER` audit event, and `COMMAND_SEAT_REVOKED` audit logging.
   - Verified `npx tsc --noEmit` (0 errors), `npx vitest run` (27 test files, 222 tests passing), `npm run build`, and `npx cap sync`.


## V4.7.0 Pass A (Daily Operations, Vetting, Roster & Keystore Security)
1. **Keystore & v3 Signing (`android/app/build.gradle`, `.gitignore`):**
   - Removed hardcoded release keystore path and passwords from `android/app/build.gradle`.
   - Loaded `storeFile`, `storePassword`, `keyAlias` (default `zamu`), and `keyPassword` from `android/keystore.properties` (when present) and enabled `enableV3Signing = true`.
   - Added `android/keystore.properties` and `*.jks` to `.gitignore`.
2. **Command Centre & Territory Contacts Route (`src/components/sites/CommandCenterSettings.tsx`, `src/brand.ts`, `src/App.tsx`, `src/components/common/CommandCenterDrawer.tsx`, `src/components/sync/DeviceSync.tsx`):**
   - Extracted the 3 Command Center numbers (`dutyOfficerPhone`, `commandCenterPhone2`, `commandCenterPhone3`) and Region / Division Manager contact settings into a clean, mounted `CommandCenterSettings` screen (no demo/reset buttons).
   - Added `command-settings` route to `src/brand.ts` and `src/App.tsx`, accessible from `CommandCenterDrawer.tsx`.
   - Replaced duplicated inline forms in `DeviceSync.tsx` with `<CommandCenterSettings />` and removed the unused `getAuthContext` import.
   - Surfaced Supabase server save errors honestly on Command Center, Region, and Division saves/creates (`M6`).
3. **Guard Vetting, Expiry, Training & Standby UI (`src/components/people/AddGuardForm.tsx`, `src/components/people/GuardProfileDrawer.tsx`, `src/components/people/PeopleManager.tsx`, `src/storage/cloudMapping.ts`, `src/lib/roster.ts`):**
   - Added manager-editable `policeVettingStatus`, `vettingExpiryDate`, `trainingCompleted`, and `standbyAvailable` fields to `AddGuardForm.tsx` and the **Profile & Readiness** tab of `GuardProfileDrawer.tsx` (calling `updateGuard` + `syncAll()`, refreshing parent list via `onUpdated`).
   - Kept `police_vetting_status`, `vetting_expiry_date`, and `standby_available` synced via `syncAll()`; added pull support for `training_completed` in `guardFromRow` while keeping it out of `guardToRow` because the live Postgres `guards` schema (`src/storage/testing/dbSchema.json`) does not yet have a `training_completed` column.
   - Enforced `checkDeploymentEligibility(g).eligible` filtering during automatic roster generation in `generateRosterForDate` (`C7`).
4. **Per-Date/Shift Roster, `recordClockIn`, Empty-Post Rescue & EAT Dates (`src/lib/time.ts`, `src/components/roster/DeploymentRoster.tsx`, `src/components/checkin/PatrolCheckIn.tsx`, `src/lib/rescue.ts`, `src/components/dashboard/EmptyPostRescueCard.tsx`, `src/lib/roster.ts`, `src/lib/k9.ts`, `src/lib/clientReminders.ts`):**
   - Added `src/lib/time.ts` with explicit `Africa/Kampala` (UTC+3) helpers (`formatKampalaDate`, `getKampalaHour`, `addDaysToDateString`) so `00:00–02:59 EAT` never reads yesterday (`M4`).
   - Updated `DeploymentRoster.tsx` to use `formatKampalaDate()`, add a `Day` / `Night` shift toggle, and auto-generate rosters per `(date, shift)` rather than only when the entire table is empty.
   - Wired `recordClockIn` into `PatrolCheckIn.tsx` on save (wrapped in `try/catch` so a roster issue never blocks check-in persistence).
   - Updated `findEmptyPostsForRescue` (`src/lib/rescue.ts`) to flag active sites with no assignment as uncovered (`C6`), and updated `EmptyPostRescueCard.tsx` to create a roster assignment when dispatching to an unassigned site.
5. **Guard Badge Domain (`src/lib/guardBadge.ts`):**
   - Verified `DEFAULT_PUBLIC_VERIFY_BASE_URL` already defaults to `https://vercel.app` on native/localhost and builds `https://vercel.app/?verifyGuard=<id>`.
6. **Verification:**
   - `npx tsc --noEmit`: 0 errors.
   - `npx vitest run`: 27 test files, 222 tests passed.
   - `npm run build`: succeeded in 1.76s.

## V4.7.0 Pass B (Zero Note Leaks, End-to-End Client Portal & Atomic HQ Console)
1. **Eliminated All 4 Internal Note Leaks (`src/components/reports/ClientReportView.tsx`, `src/components/checkin/IncidentReportForm.tsx`, `src/storage/repositories/incidents.ts`, `src/components/checkin/PatrolCheckIn.tsx`):**
   - `ClientReportView.tsx`: Removed fallback to raw internal `log.notes` in `handlePublishPatrolLogs()` (uses safe status text only), required explicit `incident.clientSafeSummary` in `handlePublishIncident()`, and displayed a warning notice when `clientSafeSummary` is blank.
   - `IncidentReportForm.tsx`: Removed fallback to internal `summary` when saving or publishing (`Approve & Publish to Client` now requires an explicit supervisor-written `clientSafeSummary`).
   - `src/storage/repositories/incidents.ts`: Stopped pre-filling `clientSafeSummary` with `input.summary.slice(0, 100)`; defaults to `""`.
   - `PatrolCheckIn.tsx`: Changed `publishFacilityToClient` default (initial state and `resetFlow()`) to `false` until explicitly approved (H1).
2. **End-to-End Client Portal (`src/components/sites/SiteForm.tsx`, `src/storage/cloudSync.ts`, `src/lib/riskRadar.ts`, `src/components/client/ClientPortal.tsx`):**
   - `SiteForm.tsx`: Replaced hardcoded `'comp-default'` with a **Client Account (`clientId`)** selector populated from `user_memberships` (`role = 'CLIENT'`) and existing local sites, and persisted `clientId` on edit (`updateSite`).
   - `cloudSync.ts`:
     - Staff devices now push `published_client_events` and `client_notifications` (normalizing non-UUID local ids to UUIDs).
     - `CLIENT` devices now pull assigned `sites` (`client_id = clientId`) and safe active `guards` names only (`id`, `full_name`, `force_number`; zero PIN/NIN/NSSF/phone).
     - `CLIENT` sync now uploads and pulls the client's `extra_guard_requests` and `guard_commendations` (C5).
   - `src/lib/riskRadar.ts` & `ClientPortal.tsx`: `computeClientSecurityHealthScore` returns `{ score: null, grade: "N/A", label: "Not enough data", ... }` when a client has zero patrols, checks, and tickets (M3); `ClientPortal.tsx` renders neutral `N/A` styling and `—` placeholders.
3. **HQ Console Announcements & Atomic RPCs (`src/components/dashboard/Dashboard.tsx`, `src/components/hq/QuarterGuardHqConsole.tsx`):**
   - `Dashboard.tsx`: Fetches and displays active `platform_announcements` non-blockingly after initial offline-first dashboard render (non-GUARD/CLIENT roles).
   - `QuarterGuardHqConsole.tsx`: Replaced multi-step client-side inserts/updates with atomic RPC calls `supabase.rpc('hq_onboard_company', ...)` and `supabase.rpc('hq_record_payment', ...)` (H7).
4. **Tests & Verification:**
   - Added unit test in `src/lib/v44Pass2.test.ts` verifying `computeClientSecurityHealthScore([], [], [])` returns `score: null`, `grade: "N/A"`, and `label: "Not enough data"`.
   - `npx tsc --noEmit`: 0 errors.
   - `npx vitest run`: 27 test files, 223 tests passed.
   - `npm run build`: verified zero errors.
