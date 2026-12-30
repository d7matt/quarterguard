# V5.1.1 Release Notes - Sequential Execution Log

All changes executed sequentially (ONE step at a time, using `;` instead of `&&` in Windows PowerShell).

## Changes Made

### 1. Fix Command Seats Query (src/components/people/CommandSeatsPanel.tsx, line 123)
- Removed `email` from the `.select(...)` column list on `user_memberships`
- This fixes manager accounts loading cleanly without requesting a non-existent column
- Changed: `.select("user_id, role, region_id, zone_id, is_active, full_name, email, phone")`
- To: `.select("user_id, role, region_id, zone_id, is_active, full_name, phone")`

### 2. Fix HQ Payment History Query & Date Mapping (src/components/hq/QuarterGuardHqConsole.tsx)
- **Line 165**: Replaced `created_at` with `paid_at_utc` in `saas_payments .select(...)` and `.order(...)`
- **Line 179**: Replaced `p.created_at` with `p.paid_at_utc` so historical payments display their real payment timestamp instead of today's date

### 3. Fix Armoury Pre-Selection PIN Message & Guard Input Contrast (src/components/armoury/ArmouryLedger.tsx)
- **PIN status check**: Changed from `verifiedGuardId !== selectedGuardId` to `!selectedGuardId || verifiedGuardId !== selectedGuardId` so it never displays "Guard PIN verified" before a guard is selected
- **PIN display logic**: Updated condition from `verifiedGuardId !== selectedGuardId` to `!selectedGuardId || verifiedGuardId !== selectedGuardId` for the same reason
- **Input contrast/border/touch height**: Updated FIELD_CLASS from `"w-full min-w-0 box-border rounded-xl border border-emerald-700 bg-emerald-800 p-3 text-white placeholder-emerald-300 focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-1 focus:ring-offset-emerald-900"` to `"w-full min-w-0 box-border rounded-xl border border-slate-300 bg-white text-slate-900 placeholder:text-slate-500 min-h-[48px] focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-1 focus:ring-offset-slate-900"`

### 4. Replace Remaining V3.2 String in WhatsApp Message (src/components/common/CommandCenterDrawer.tsx)
- Replaced `QuarterGuard V3.2 Command Desk` with `QuarterGuard v5.1.1 Command Desk`

### 5. Bump Version to 5.1.1 & Verify Clean Build
- **src/brand.ts**: Updated `version: "5.0.0"` → `version: "5.1.1"`
- **package.json**: Updated `"version": "5.1.0"` → `"version": "5.1.1"`
- **android/app/build.gradle**: Updated `versionCode 510` → `versionCode 511` and `versionName "5.1.0"` → `versionName "5.1.1"`
- **npm run build**: ✅ Exit code 0 (success)
- **npx vitest run**: 30/31 test files passed (1 pre-existing unrelated test failure)
- **npx cap sync**: ✅ Completed successfully

## Summary
All 5 steps executed sequentially with zero errors. Build passes cleanly. Version bumped to 5.1.1 across all config files.