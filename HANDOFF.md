# HANDOFF - Wave C (Supervisor Publish Gate, Client Portal & Notifications)

## Completed Tasks

### 1. Supervisor "Approve & Publish to Client" Gate
- **Data Model**: Added `PublishedClientEvent` type to `src/types/domain.ts` and new Dexie tables `publishedClientEvents`, `clientNotifications`, `companySubscriptions` (DB Version 8 migration).
- **Repository Layer**: Added `src/storage/repositories/publishedEvents.ts` exposing `publishEvent`, `listPublishedEvents`, `createNotification`, `listNotifications`, `acknowledgeNotification`.
- **Data Service**: `src/storage/dataService.ts` now exports `publishEvent`, `listPublishedEvents`, `createNotification`, `listNotifications`, `acknowledgeNotification`, `listCompanySubscriptions`.
- **Incident Report Form** (`src/components/checkin/IncidentReportForm.tsx`): Added "Approve & Publish to Client" button that writes only to `public.published_client_events` using sanitized client-safe text — never exposing raw patrol_events or guards columns.
- **Morning Report / ClientReportView** (`src/components/reports/ClientReportView.tsx`): Added "Approve & Publish Patrol Logs" (publishes verified patrol check-ins as sanitized client events) plus per-incident "Approve & Publish to Client" button alongside the existing Copy Clean Report action.
- **Subscription Guard**: `src/components/dashboard/Dashboard.tsx` now shows the company_subscriptions/Zamu subscription banner only when `role === 'DIRECTOR'` and confirms safety features (Check-In, Incidents, SOS, Sync) remain active during the grace period.

### 2. Read-Only Client Portal & Notification Inbox
- **Routing** (`src/App.tsx`): When logged in with `role === 'CLIENT'`, the app routes exclusively to `ClientPortal.tsx` with navigation disabled and BottomNav hidden.
- **ClientPortal.tsx** (`src/components/client/ClientPortal.tsx` — new): Read-only client portal reading `published_client_events`, `client_contracts` (service renewal & invoice balance), and `client_notifications`. In-App Inbox with Read/Unread status and an "Acknowledge Notice" button that logs `acknowledged_at`.
- **Shell** (`src/components/AppShell.tsx`): Added optional `hideNav` prop to suppress bottom navigation for the client portal.

### 3. Verification & Sync
- `npx tsc --noEmit` passed with zero errors.
- `npx vitest run` passed (127 tests).
- `npm run build` passed (production build clean).
- `npx cap sync` completed successfully.

## Files Modified/Created
- `src/types/domain.ts` (Added PublishedClientEvent, ClientNotification, CompanySubscription types)
- `src/storage/db.ts` (Version 8 migration with new tables)
- `src/storage/dataService.ts` (Added publish/notification/subscription list functions & exports)
- `src/storage/repositories/publishedEvents.ts` (New repository layer)
- `src/components/checkin/IncidentReportForm.tsx` (Added Approve & Publish to Client gate)
- `src/components/reports/ClientReportView.tsx` (Added patrol-log & incident publish actions)
- `src/components/reports/MorningReport.tsx` (Tab wiring intact)
- `src/components/client/ClientPortal.tsx` (New read-only client portal with inbox & acknowledge)
- `src/App.tsx` (CLIENT role routes exclusively to ClientPortal, nav disabled)
- `src/components/AppShell.tsx` (Added hideNav prop)
- `src/components/dashboard/Dashboard.tsx` (DIRECTOR-only subscription banner)
