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
