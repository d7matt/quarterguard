# HANDOFF.md

## V4.1.1 — TypeScript Fixes & Auth Subscription Alignment

**Version bumped to 4.1.1** across:
- `package.json`
- `src/brand.ts`
- `android/app/build.gradle` (versionCode 411, versionName "4.1.1")

### Changes implemented:
1. **TypeScript & App Compilation Fixes (`src/App.tsx`, `src/lib/auth.ts`)**:
   - Added `subscribeToAuth` exported function in `src/lib/auth.ts` using Supabase's `onAuthStateChange`.
   - Re-exported `regionName` and `zoneName` in `src/lib/auth.ts` to satisfy dependents like `RoleAuthModal.tsx`.
   - Properly defined `isReady` and `showRetry` state variables in `src/App.tsx`.
   - Corrected imports: removed unused `ScreenHeader`, imported `CommandCenterDrawer`.
   - Cleaned up unused `seedDemoData` leftover call.

2. **Verification**:
   - `npx tsc --noEmit` — passed with zero errors.
   - `npx vitest run` — passed (151 tests across 17 files).
   - `npm run build` — passed (zero errors, dist bundle successfully generated).
   - `npx cap sync` — passed (assets synced to Android).

V4.1.1 complete.

## V4.1.0 — Multi-Device Hardening: Full Multi-Device Cloud Sync (Pass 2)

**Version bumped to 4.1.0** across:
- `package.json`
- `src/brand.ts`
- `android/app/build.gradle`

### Changes implemented:

1. **Never seed fake demo data into a real cloud account.**
   - `seedExecutiveDemo()` in `src/storage/dataService.ts` now returns early when `isSupabaseAuthenticated()` is true, so a fresh company starts clean and pulls real master data from Supabase.
   - `DeviceSync.tsx` "Load Exec Demo" is blocked when authenticated with a real Supabase account.

2. **Bidirectional multi-device sync for all core tables (`src/storage/cloudSync.ts` — new `syncAll()`).**
   - Pushes unsynced local records AND pulls company-scoped records using exact shared cloud UUIDs across all tables:
     - companies (duty_officer_phone, duty_officer_name, client_desk_phone)
     - sites (gate_code, lat, lng, post_type, post_orders, checkpoints, enforce_order, client_id)
     - guards (force_number, full_name, role, pin_salt, pin_hash, police_vetting_status, issued_kit, is_active — guard created on Phone A immediately unlocks Phone B with their PIN)
     - roster_assignments
     - patrol_events (AWAKE_CHECK_MISSED welfare alerts, SCAN, HANDOVER, DUTY_LOG)
     - incidents & published_client_events (supervisor-approved client events pushed up so ClientPortal on another phone sees them)
     - armoury_logs, pay_statements, leave_requests, client_tickets (new tickets pushed up; status/resolution replies pulled back down to the client)
   - All remote pulls paginated with `.range(0, 499)`, idempotent Dexie `put` upserts.

3. **Honest Delivery Status Badges.**
   - `ClientTicket` gained `syncedAtUtc`. New tickets are saved with `syncedAtUtc: null` ("Saved on phone (Pending sync)").
   - After `syncAll` confirms receipt, `syncedAtUtc` is set → "Sent · HH:MM".
   - `ClientPortal.tsx` ticket cards now render honest Saved vs Sent badges instead of claiming delivery while local-only.

4. **Verification & Bump to 4.1.0.**
   - Added `src/storage/cloudSync.multiDevice.test.ts` — integration tests for multi-device sites + guards + client_tickets + pay_statements sync and honest Saved vs Sent status.
   - `npx tsc --noEmit` — passed (0 errors).
   - `npx vitest run` — passed (151 tests across 17 files).
   - `npm run build` — passed (fresh dist bundle).
   - `npx cap sync` — passed (dist copied to Android assets).

V4.1.0 complete.

## V4.0.1 — Multi-Device Sync & Audit Blocker Fix

**Version bumped to 4.0.1** across:
- `package.json`
- `src/brand.ts`
- `android/app/build.gradle`

### Fixes implemented:
1. **B1 — Guard Portal Reload & Camera First-Tap Bug**:
   - Replaced nested `<form>` in `RoleAuthModal` and `GuardPortal` with `<div>` + `type="button"` to prevent accidental page reloads.
   - Simplified navigation.
   - Refactored `PatrolCheckIn.tsx` to keep `<video ref={videoRef}>` mounted in the DOM (hidden/visible toggle) ensuring `videoRef.current` is always available for the first camera tap.
   - Collapsed PIN form into "✓ PIN Verified" badge once successful.
   - Updated UI text for manual site entry to prompt QR scanning.

2. **B2 & B3 — Full Master Data Sync & Cloud Persistence**:
   - Persisted `clientId`, `regionId`, `zoneId`, `companyId` in cached `UserMembership`.
   - Initialized auth state synchronously on app boot.
   - Disabled fake demo data seeding when authenticated with a real Supabase account in `src/storage/dataService.ts`.
   - `pullRemoteChanges` and `pushUnsyncedEvents` logic in `src/storage/cloudSync.ts` now strictly enforces real `companyId`.

3. **B4 — Real Post Orders, Welfare Status & 32-Bit ARM Support**:
   - GuardPortal dynamically loads the guard's actual assigned site postOrders.
   - Triggered immediate cloud sync on AWAKE_CHECK_MISSED and displayed honest status ("Sent to Duty Officer" vs "Saved offline").
   - Confirmed `android/app/build.gradle` splits ABI for both 32-bit (armeabi-v7a) and 64-bit (arm64-v8a) support.

### Verification:
- `npx tsc --noEmit` — passed (0 errors, including GuardLookupInput.tsx fixes)
- `npm run build` — passed (fresh dist bundle built)
- `npx cap sync` — passed (dist copied to Android assets)

V4.0.1 complete.

## V4.0.2 — Real-Phone QR Sheet & GPS Setup UX Fix

### Fixes implemented:
1. **QrView.tsx — Trapped Full-Screen QR View fixed:**
   - Always renders a visible top bar with ← Back ("← Back to Sites & Gate QRs") and Share / Save QR buttons (buttons hidden only in `@media print` via `print:hidden`).
   - On native Android (`Capacitor.isNativePlatform()`), renders the QR card onto an HTML `<canvas>` as a crisp PNG, saves it via `@capacitor/filesystem` (`Directory.Cache`), and opens `@capacitor/share` so the user can send it directly to WhatsApp or another phone without leaving the app trapped. Web fallback keeps print/download behavior.
   - Replaced the leftover "AskariPulse Security Patrol" footer text on the QR card with "Zamu · by QuarterGuard".

2. **SiteForm.tsx — Early-Accept Option on Site GPS Countdown:**
   - Clarified helper text: "Stay at the post! GPS best-fix countdown — collecting median GPS at the gate for a 75m geofence."
   - Once >= 3 GPS readings are collected, displays a secondary "Use Current GPS Fix Now" button so testers don't have to wait all 60 seconds.
   - Countdown runs 60 seconds; on expiry, applies the median fix automatically.
   - Replaced the old "Capture Site GPS (10-fix median)" button with the new countdown-based capture.

### Verification:
- `npx tsc --noEmit` — passed (0 errors)
- `npm run build` — passed (fresh dist bundle built)
- `npx cap sync` — passed (dist copied to Android assets)