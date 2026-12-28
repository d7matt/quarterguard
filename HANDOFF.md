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
