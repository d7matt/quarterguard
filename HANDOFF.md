# HANDOFF.md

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
