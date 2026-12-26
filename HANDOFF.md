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