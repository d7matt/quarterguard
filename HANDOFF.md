# HANDOFF.md

## V4.1.2 Bugfix Summary

- **Fixed Blank White Screen Crash:**
  - Added `<ErrorBoundary>` to `src/components/common/ErrorBoundary.tsx` and wrapped `AppShell` in `App.tsx` to handle rendering errors gracefully.
  - Ensured `Dashboard` defaults to empty arrays for local tables and handles 0/undefined data safely.

- **Eliminated 60s Hang:**
  - Removed synchronous blocking on storage initialization.
  - Implemented a 2s `Promise.race` timeout for `initDatabase`, making `setIsReady(true)` trigger within 2s even if storage is slow.
  - Moved `syncAll()` to a non-blocking background call (`void syncAll()`) that runs after the UI is rendered.
  - Hid bottom navigation bar on the unauthenticated login screen.

- **UI Improvements:**
  - Fixed header truncation on small devices by compacting brand and version information.
  - Combined version and online status into a compact, fixed-width area in `src/components/AppShell.tsx`.

- **Version Bump:**
  - Bumped version to `4.1.2` in `src/brand.ts`, `package.json`, and `android/app/build.gradle`.
  - Added regression test `src/App.authFlow.test.tsx` verifying dashboard visibility within 2s for fresh sessions.

- **Verified:**
  - `npx tsc --noEmit` pass (0 errors).
  - `npx vitest run` pass (152 tests passed).
  - Application builds and runs correctly.
