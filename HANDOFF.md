# HANDOFF

## Hardening Pass 2 — B4, B5, Role Isolation

### B4 — Live GPS & Configured Responder (SOS)
- Removed hard-coded "Ntinda View, GPS 0.35, 32.60" string from GuardPortal SOS flow.
- SOS now requests a fresh live GPS reading via @capacitor/geolocation (enableHighAccuracy: true), falls back to web geolocation, then "GPS unavailable — check last site".
- Routes to configured duty officer / ops manager number (no silent fake placeholder); settings warning shown in CommandCenterDrawer when no responder number configured.
- CommandCenterDrawer also upgraded to live GPS via Capacitor.

### B5 — Honest Welfare Check Persistence
- Removed console.log-only mock. Missed and confirmed "Are You Awake?" checks now write real PatrolEvent records (kind: DUTY_LOG, status AWAKE_CHECK_MISSED / AWAKE_CONFIRMED) to localStorage + cloud sync queue.

### Strict Role-Gated Routing & Demo Sandbox
- "Enter Offline Demo Sandbox" hidden unless VITE_ENABLE_DEMO_SANDBOX === 'true'.
- GUARD logins route exclusively to GuardPortal (no management tabs).
- CLIENT logins route exclusively to ClientPortal immediately.
- Removed hard-coded "Enterprise PSO License ACTIVE until 2027-12-31"; subscription status rendered from company_subscriptions or "Pilot Mode".
- MoneyAtRiskCard already computes on mount.

### Verification
- npx tsc --noEmit: 0 errors
- npx vitest run: 128/128 passed

---

## V3.5.1 Real-Phone UI & Layout Polish Pass

### 1. Compact Header & Remove Redundant Command Hub Card
- `src/components/AppShell.tsx`: Added compact Online (emerald pill with dot) / Offline (slate pill with dot) status indicator next to `v3.5.0` without text wrapping on 360px mobile screens (`whitespace-nowrap`).
- `src/components/dashboard/Dashboard.tsx`: Removed redundant "Command Hub — QuarterGuard operations overview" header card so Money at Risk, Live Shift Pulse, and Module Cards sit immediately above the fold on mobile screens.

### 2. Silent Sites Alert Layout Cleanup
- `src/components/dashboard/Dashboard.tsx`: Restructured Silent Sites card layout to `flex-col gap-1`, stacking the "Silent Sites (X of Y)" header above the clean comma-separated list of sites without horizontal text collision.

### 3. Fix Monthly Invoice Proof Table Clipping
- `src/components/reports/ClientReportView.tsx`: Compacted column headers to "Client / Site", "Sched.", "Verified", "Rate" inside the `overflow-x-auto` wrapper to eliminate percentage column clipping on 360px devices.

### 4. Clean Check-In Camera Placeholder & Hide Demo Button in Production
- `src/components/checkin/PatrolCheckIn.tsx`: Added camera active state tracking (`cameraRunning`) to hide the `<video>` element when stopped and display a clean viewfinder placeholder ("Camera ready — tap Start camera to scan Gate QR").
- `src/components/sites/DataUtilities.tsx`: Gate-kept "Seed Sample Night Logs (Demo)" button behind `import.meta.env.VITE_ENABLE_DEMO_SANDBOX === 'true'`.

### 5. Verification
- `npx tsc --noEmit`: 0 errors
- `npx vitest run`: 128/128 tests passed
- `npm run build`: Build succeeded with zero errors
- `npx cap sync`: Android assets synchronized cleanly

---

## Deployment Roster Mobile Polish Pass

### 1. Title Header Cleanup
- Removed outer `ScreenHeader` title card ("QUARTERGUARD · 3.5.0 · Deployment Roster") from `src/App.tsx`'s `RosterPage` so "Deployment Roster & Parade Board" sits cleanly at the top without redundant header wrapping.

### 2. Stat Cards Compacting
- `src/components/roster/DeploymentRoster.tsx`: Transformed statutory cards (COVERED POSTS, LATE ARRIVALS, EMPTY / ABSENT) into a tight 3-column horizontal grid (`grid grid-cols-3 gap-2`) with compact padding (`p-3`) and responsive text sizes (`text-[10px] sm:text-xs`, `text-xl sm:text-3xl`).
- Ensures Active Sites Deployment list and standby assignment buttons appear immediately above the fold on mobile screens.

### 3. Build & Sync Verification
- `npm run build`: Succeeded cleanly with 0 TypeScript / bundle errors.
- `npx cap sync`: Successfully copied web assets to Android platform.