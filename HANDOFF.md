# HANDOFF — AskariPulse

## Pass 2 (V2.9) — Reliable QR Camera Scanner + Site Post Orders

Completed:
- Cross-device QR scanner in `src/components/checkin/PatrolCheckIn.tsx`: keeps `BarcodeDetector` when available, adds `@zxing/browser` fallback decoding, plus manual gate-code/site entry.
- Site-specific Post Orders: added `postOrders?: string` to `Site` and `SiteInput` (`src/types/domain.ts`), input field in `src/components/sites/SiteForm.tsx`, and a "Post Orders / Assignment Instructions" card with "Post Orders Verified" checkbox in `PatrolCheckIn` once a site is scanned.
- Verified: `npx tsc --noEmit` (0 errors), `npx vitest run` (10 files, 110 tests passed), `npm run build` (success), `npx cap sync` (success).

V2.9 complete.

## Fix — Android native package alignment (V2.9 crash on launch)
- Moved `MainActivity.java` and `DeviceIntegrityPlugin.kt` from `android/app/src/main/java/com/askaripulse/app/` to `android/app/src/main/java/ug/quarterguard/zamu/`, updated package declarations to `ug.quarterguard.zamu`, removed old `com/` directory.
- `AndroidManifest.xml` uses `.MainActivity` (resolves to `ug.quarterguard.zamu.MainActivity` under namespace `ug.quarterguard.zamu`); no `@capacitor-mlkit/barcode-scanning` dependency present, so no mlkit meta-data required.
- Verified: `npm run build` (success), `npx cap sync` (success).

## Polish — V2.9.1 UI polish pass (Dashboard & AppShell)
- Dashboard.tsx: Posts Covered KPI and Parade Roster badge now driven by same coveredCount/totalSites calc; amber "N Pending" when 0 covered, green "All Covered" only when coveredCount === totalSites && totalSites > 0.
- Semantic colors: Active Alerts red only when >0, Weapons Out amber when >0, else slate; subtitles text-slate-600; card badges bottom-aligned (flex flex-col justify-between, mt-auto).
- AppShell.tsx: merged "Saved on device"/"Offline-ready" into single "Offline OK" pill; tightened header spacing; removed redundant hero banner; all 6 module cards above fold.
- Verified: `npx tsc --noEmit` (0 errors), `npm run build` (success), `npx cap sync` (success).

V2.9.1 complete.

## V3 Wave 1 — Cloud-Connected, Multi-Region & Role-Scoped
- Installed @supabase/supabase-js; added src/lib/supabase.ts typed client (graceful null when env missing).
- Added src/lib/auth.ts (email/password sign-in, user_memberships fetch, regions) and src/components/auth/CloudLoginModal.tsx.
- Added syncedAtUtc to CheckInLog; created src/storage/cloudSync.ts (push unsynced events with ignoreDuplicates, pull updates).
- Verified: tsc, vitest (110 tests), build, cap sync.