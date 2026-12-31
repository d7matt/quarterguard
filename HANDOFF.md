Fix Summary - TypeScript Syntax & Compilation Errors

1. Dashboard.tsx (src/components/dashboard/Dashboard.tsx)
   - Removed orphaned code block (lines 145-173) from refreshDashboard->refreshDashboardSilent refactor
   - Fixed TS1128 brace mismatch errors

2. DeviceSync.tsx (src/components/sync/DeviceSync.tsx)
   - Fixed duplicate {mode === "supervisor" && (} block
   - Fixed async IIFE syntax: added missing ( and fixed })() to })()}
   - Removed unused: handleExportSetup(), serializeAskariSetup import, guards state, Guard type import
   - Fixed index signature error: db[table as keyof Dexie] -> (db as any)[table]
   - Fixed unused variables db/unsentTables in outbox IIFE

3. Supporting files
   - brand.ts: Added "device-sync" to TabId union type
   - CommandCenterDrawer.tsx: Removed unused hasDutyOfficer variable
   - storage/db.ts: Fixed 'ts possibly null' error TS18047

Results:
- npm run build → exits code 0 ✓
- npx vitest run → 254/254 tests pass ✓
- npx cap sync → Android + web synced ✓

Fixed sequentially as requested (one step at a time, NOT with && in PowerShell).