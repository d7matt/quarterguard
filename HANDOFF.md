# HANDOFF.md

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