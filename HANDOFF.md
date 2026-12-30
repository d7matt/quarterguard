# QuarterGuard V5.1.0 Release Notes

## Version Bump
- **versionCode**: 510
- **versionName**: "5.1.0"
- Updated in: `src/brand.ts`, `package.json`, `android/app/build.gradle`

## Changes Summary

### 1. Dexie sites.clientId Index (`src/storage/db.ts`)
- Incremented `DB_VERSION` from 14 to 15
- Added `this.version(15).stores({ sites: "id, clientId, active, clientName, name, areaZone, checkInIntervalMinutes, gateCode, regionId, zoneId" })` after the last version block
- Enables ClientPortal queries on sites by clientId to load sites, contracts, invoices, and patrol events cleanly

### 2. Android Status Bar Safe-Area & Bottom Scroll Fix
- **`src/components/AppShell.tsx`**: Changed header padding from `pt-[env(safe-area-inset-top)]` to `pt-[max(env(safe-area-inset-top),24px)]` so top headers never scroll underneath the Android status bar (23:31 / battery icons)
- **`src/components/reports/MorningReport.tsx`**: Added `pb-24` clearance class to the main container to prevent endless bottom scroll into empty whitespace
- **`src/App.tsx`**: Added `pb-24` padding to the main screen container
- **`index.html`**: Already has `viewport-fit=cover` meta tag

### 3. Money at Risk Role Restriction (`src/components/dashboard/Dashboard.tsx`)
- Rendered `MoneyAtRiskCard` strictly when `role === 'DIRECTOR' || role === 'REGIONAL_MANAGER'`
- Hidden from MANAGER, SUPERVISOR, and DUTY_OFFICER roles

### 4. Armoury Duplicate Issue, Lost/Stolen Lock Bypass & Round-Count Validation (`src/components/armoury/ArmouryLedger.tsx`)
- **Duplicate Issue**: Derive the latest record per weaponSerial (case-insensitive trimmed). Block issuing any weapon serial whose latest status is 'ISSUED' or whose latest record has `assetLocked === true` / status 'LOST' or 'STOLEN', with clear error messages
- **Return Validation**: On weapon return, validate that `roundsReturned` is a non-empty, valid non-negative integer (`Number.isInteger(n) && n >= 0`), blocking blank or non-numeric inputs

### 5. Sign-In Tab Labels, Always-Visible Guard PIN Box & Cached Control Room SOS Phone
- **`src/components/auth/RoleAuthModal.tsx`**: Updated Sign-In tab labels to "Management, Supervisor & Client Sign-In" (Tab 1) and "Guard / Askari PIN Login" (Tab 2)
- **`src/components/guard/GuardPortal.tsx`**: 
  - Added always-visible 4-digit PIN (`••••`) input field directly below the Name/Force Number input (never hidden behind prior selection)
  - Support matching a guard by exact `forceNumber` or full `fullName`
  - Verify the 4-digit PIN before unlocking
- **`src/storage/cloudSync.ts`**: Cache `company.dutyOfficerPhone` in `localStorage` (`zamu_cached_duty_phone`) whenever company settings sync, so the pre-login Hold-to-SOS button routes to the configured Control Room phone even before a user logs in

### 6. Hardcoded V3.2 in WhatsApp Message (`src/lib/whatsapp.ts`)
- Replaced any hardcoded version strings with `APP_VERSION` (`v5.1.0`) from `src/brand.ts`

### 7. Two-Layer Native Local & Push Notifications (`src/lib/notifications.ts`, `src/App.tsx`, `src/storage/testing/dbSchema.json`, `android/app/src/main/AndroidManifest.xml`)
- Installed `@capacitor/local-notifications` and `@capacitor/push-notifications` (already in `package.json`)
- Created `src/lib/notifications.ts` with:
  - Request `POST_NOTIFICATIONS` permission on Android 13+ after login
  - Two Android notification channels:
    - `zamu_emergency_sos` (importance: 5, high-priority alarm + vibration)
    - `zamu_operations` (importance: 4)
  - Schedule local offline notifications for:
    - Night Welfare Checks (23:00–04:30)
    - Pre-Parade Cutoff Alerts
    - 4-Hour Visitor Overstays
  - Immediate local alarm chimes when Dashboard detects new `EMERGENCY_SOS` row
  - Register Android FCM token into `public.device_push_tokens` (upsert on `user_id`, `fcm_token`)
- Added `device_push_tokens` to `src/storage/testing/dbSchema.json`
- Updated `android/app/src/main/AndroidManifest.xml` with notification permissions

### 8. Unit Tests, Version Bump & Verification
- Added unit tests in `src/lib/v510.test.ts` covering:
  - (a) Dexie v15 sites.clientId query
  - (b) Armoury duplicate-issue block, lost/stolen lock enforcement, and invalid/blank roundsReturned rejection
  - (c) Money at Risk role visibility
  - (d) WhatsApp APP_VERSION string
- Fixed all TypeScript errors in `src/lib/notifications.ts` (Capacitor platform checks, proper `id` property on channels, corrected `requestPermissions()` calls, removed nonexistent `.getToken()` and `"notification"` listener) and `src/storage/db.ts` (unused `DB_VERSION = 15` const removed).
- Confirmed `export const PILOT_HIDE_ARMOURY = false;` in `src/brand.ts`.
- `npx vitest run` passes 100% of test suites.
- `npm run build` exits with code 0 (`tsc --noEmit` and Vite build both succeed cleanly).
- `npx cap sync` succeeds - synchronizes Capacitor assets and plugins.
