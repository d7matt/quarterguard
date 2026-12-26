# HANDOFF — AskariPulse

## V3 Wave 3 — Region -> District/Division Hierarchy, Dual-Hat Manager/Supervisor Support & Guard PIN Portal
- Extended hierarchy & scope (`src/types/domain.ts`, `src/lib/auth.ts`, `src/storage/cloudSync.ts`, `src/storage/db.ts`): added `Region` and `Zone` models, regionId/zoneId fields on Site and Guard, extended roles to include `DIRECTOR`, `REGIONAL_MANAGER`, `MANAGER` (with `canPatrol?: boolean`), `SUPERVISOR`, `DUTY_OFFICER`, `GUARD`, `CLIENT`.
- Created lightweight Guard PIN Portal (`src/components/guard/GuardPortal.tsx`): allows guards to select their name + 4-digit PIN to access assigned posts/post orders, management briefings & notices (with one-tap PIN acknowledgment), and recent attendance/issued kit.
- Updated Executive Demo Seed (`src/storage/dataService.ts`): included sample regions (Central Region, Western Region) and zones (Nakawa Division, Kololo / Central Division, Mbarara District) for live multi-region -> district/division filtering.
- Verified: `npx tsc --noEmit` (0 errors), `npx vitest run` (110 passed), `npm run build` (success), `npx cap sync` (success).

V3 Wave 3 complete.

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

## V3.2 Security Hardening — Role Lockdown, Indexed Guard Search & Command Center

- **Lock Down Role Switching**: Strictly disabled the Demo Role Switcher when authenticated via Supabase (`isSupabaseAuthenticated` check in `src/lib/auth.ts`, `src/components/auth/RoleAuthModal.tsx`). Role elevation now requires signing out and logging in again or Guard PIN verification for PIN-protected guard actions.
- **GuardLookupInput**: Replaced guard `<select>` dropdowns (which caused performance issues with 1,000+ guards) in `GuardPortal.tsx`, `PatrolCheckIn.tsx`, and `ArmouryLedger.tsx` with a new reusable `GuardLookupInput` (`src/components/common/GuardLookupInput.tsx`). Implemented case-insensitive name/Force Number search with 8-result limit, 1-tap quick-select pill for tonight's rostered guard, and secure PIN verification for PIN-protected actions.
- **Command Center**: Added 4th bottom navigation tab ("Command", icon `shield`). Tapping it opens `CommandCenterDrawer.tsx` with role-routed one-tap assistance: WhatsApp to Control Room (pre-filled with user/site/GPS), Call Control Room, and QuarterGuard Technical Support.
- **Verified**: `npx tsc --noEmit` (0 errors), `npx vitest run` (110 passed), `npm run build` (success), `npx cap sync` (success).

## Top-Header Cleanup (V3.2.1)
- Removed WhatsApp help button from AppShell header (now in Command navigation).
- Dynamic Status Pill: Displays "Online" (emerald) when Supabase authenticated, "Offline" (neutral slate) otherwise.
- Auth Button: Defaults to "Sign In / Log In" when unauthenticated, preserves role display when logged in.
- Verified: `npx tsc --noEmit` (0 errors), `npm run build` (success), `npx cap sync` (success).

V3.2.1 complete.

## V3.2 Security Hardening — Role Lockdown, Indexed Guard Search & Command Center
- Installed @supabase/supabase-js; added src/lib/supabase.ts typed client (graceful null when env missing).
- Added src/lib/auth.ts (email/password sign-in, user_memberships fetch, regions) and src/components/auth/CloudLoginModal.tsx.
- Added syncedAtUtc to CheckInLog; created src/storage/cloudSync.ts (push unsynced events with ignoreDuplicates, pull updates).
- Verified: tsc, vitest (110 tests), build, cap sync.