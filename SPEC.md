# AskariPulse — Product Specification (v0.2 approved)

Status: Approved by the Founder on 24 Dec 2026. No app code has been written yet.
Owner: Boss/PM. Implementers: @backend, @frontend, @mobile, @qa.

## 1. Product summary
AskariPulse is an offline-first app for Ugandan Private Security Organisations (PSOs). Guards and supervisors use it at site gates to check in with a unique QR code. Each check-in records the guard, site/post, timestamp, GPS or manual location, and status (ALL_CLEAR, INCIDENT, or RELIEF_LATE). A morning report summarises the night shift for a client and can be copied to WhatsApp or printed/exported as PDF.

Later expansions: Armory tracking and Guard Payroll. The v1 data model keeps IDs, timestamps, statuses, and schema versioning clean so those modules can be added without rewriting log history.

## 2. Goals
- Work fully offline. No server or internet connection is required in v1.
- Make gate check-in fast and clear in low-connectivity, low-light conditions.
- Keep an accurate, auditable local record of every check-in.
- Give supervisors a simple night-shift compliance view and a client-ready morning report.
- Use a mobile-first Android experience with a clean desktop/manual fallback.
- Leave the data model extensible for Armory and Payroll later.

## 3. Non-goals for v1
- Cloud sync, user accounts, or multi-device reporting.
- Payroll calculations, armory inventory, or custody workflows.
- Automated guard rotas/shift scheduling beyond the site check-in interval.
- Server-side security, remote wipe, or multi-site aggregation across devices.

## 4. Tech stack
- Vite + React + TypeScript (strict).
- Tailwind CSS v4 using `@import "tailwindcss";` and `@tailwindcss/postcss` in PostCSS. A tailwind.config.js is not required in v4.
- Capacitor for Android.
- Local storage: IndexedDB via Dexie through a small, clean storage service/repository layer. localStorage is limited to small preferences such as the last selected guard. The important rule is that UI code talks to a storage service, not raw browser APIs.
- Proposed libraries: qrcode for QR generation, @zxing/browser for live camera scanning with a Capacitor Camera photo fallback, @capacitor/geolocation, @capacitor/camera, jsPDF for PDF export, and Capacitor Filesystem/Share for saving or sharing the PDF on Android.
- State: React hooks plus one app data context. No Redux/state library in v1.
- Testing: Vitest for pure domain logic (QR parsing, validation, compliance maths, report totals). Typecheck and production build must pass with zero errors.

## 5. Data model (local only)
All records are local to the device. Every record has an id, createdAt, updatedAt, and schemaVersion where practical.

### Site
- id: string
- name: string (required)
- clientName: string (required)
- areaZone: string (required, e.g. Ntinda, Namanve, Kololo)
- checkInIntervalMinutes: number (required, 5–1440)
- gateCode: string (required, unique per site, e.g. 12 unambiguous characters)
- gateQrPayload: string (required, e.g. `AP1|<gateCode>`)
- address?: string
- notes?: string
- active: boolean
- createdAt, updatedAt

v1 has one gate/QR per site. A site is a post. Multiple gates per site is a later extension; the log already references siteId, so adding gateId later is feasible without losing history.

### Guard / Supervisor
- id: string
- name: string (required)
- badgeForceId: string (required, unique)
- role: "GUARD" | "SUPERVISOR"
- phone?: string
- active: boolean
- createdAt

There is no login/account system in v1. The supervisor or manager adds guards and selects the guard on the device. See decisions.

### Patrol Check-In Log
- id: string
- siteId: string (required, must exist)
- guardId: string (required, must exist)
- timestampUtc: string (ISO 8601 UTC, required)
- status: "ALL_CLEAR" | "INCIDENT" | "RELIEF_LATE" (required)
- locationMethod: "GPS" | "MANUAL" (required)
- gps?: { lat: number; lng: number; accuracyMeters?: number; capturedAt?: string }
- manualLocation?: { label: string; note?: string }
- notes?: string
- source: "QR" | "MANUAL_SITE" | "MANUAL_CODE"
- schemaVersion: number
- createdAt: string

Rules:
- Timestamp must be valid and not more than a small clock-skew amount in the future. Store UTC; display Africa/Kampala time.
- GPS coordinates must be in range. Accuracy is optional but useful.
- INCIDENT and RELIEF_LATE should require a short explanation/notes. ALL_CLEAR may be blank.
- Manual location should include a short label (for example "Main gate, north side") or an explicit "Not recorded" value so the audit trail is clear.
- Duplicate check: same guard and site within 2 minutes produces a warning and allows override, so a genuine second scan is not blocked.
- Logs are append-only in normal use. Deleting logs is a deliberate, labelled action and should require confirmation.

### Seed data
On first launch only, create realistic fictional Ugandan demo sites and guards. Suggested six sites: Ntinda, Namanve, Kololo, Buziga, Kyadondo, and Lubowa, with clients such as retail, logistics, residential, and industrial. Suggested intervals: 30, 60, 90, and 120 minutes. Include 6–8 guards, at least one supervisor, and realistic Ugandan names and badge/force IDs. Use clearly fictional client names. Do not overwrite existing data. A reset utility clears data and the seed flag so the next launch reseeds. A one-click "Seed Sample Night Logs" action (Settings/Dashboard) must create a realistic sample night using real sites/guards so the Morning Report and Dashboard can be tested immediately; it must not overwrite real logs. Demo logs are optional seed data, not a substitute for live check-ins.

## 6. Compliance and alerts (v1 definition)
v1 uses a simple site-level coverage model, not a full rota engine:
- Night shift is 20:00–06:00 Africa/Kampala by default.
- For each active site in a shift, expected check-ins = shift duration divided by the site check-in interval, rounded up.
- Completed/logged check-ins = valid logs for that site in the shift. Extra logs from multiple guards do not create extra expected slots in v1.
- Missed = max(0, expected − logged).
- A site with no logs is a missed/no-check-in alert.
- A site is "Due now" when the last check-in is older than its interval; "Overdue" when it is past a sensible grace period.
- INCIDENT and RELIEF_LATE still count as a check-in for coverage but appear as exceptions.
- Overall compliance is the average of site-level percentages, clearly labelled as a v1 approximation.
- Dashboard shows expected, logged, missed, last check-in, and status. Alerts list the most important issues, not every site.
- This simplification is intentional. Guard rotas, multiple posts, and shift assignments can be refined later, especially with Payroll/Armory.

## 7. Screens and behaviour
All screens use a mobile-first layout with a bottom tab bar containing exactly four tabs: Dashboard, Sites & QR, Patrol Check-In, and Morning Report. Large tap targets, readable type, high contrast, safe-area insets, and support for font scaling. Light theme in v1; colour/status chips must remain distinguishable in grayscale. Desktop uses a readable max-width layout and the manual fallback is always available.

### Dashboard
- Header with local date, night-shift status, and a "saved on this device" offline indicator.
- Compliance summary: overall percentage, expected vs logged vs missed, incidents, late reliefs.
- Per-site list: site, client, last check-in, due/overdue/no-check-in state, mini compliance bar.
- Alerts: no check-in, overdue, incidents, late reliefs. Show the most relevant items and link to the report/detail.
- Recent patrol feed: latest 5–10 logs with site, guard, badge, status chip, time, and GPS/manual marker.
- Quick action to start a check-in.
- Useful empty/loading states; seed data means the dashboard should be useful immediately.

### Sites & QR
- Site list with name, client, area/zone, interval, active state, and last check-in context.
- Add/edit form with required-field validation and interval bounds. Editing site details must not silently change the QR.
- QR view for one site: large scannable QR, gate code, site/client details, Print, Download PNG, and Regenerate QR with a clear warning that printed signs become invalid.
- Print layout should be suitable for A4/letter, with a quiet zone, high contrast, site name, client, gate code, and short scanning instructions. Download should produce a high-resolution PNG (and SVG if practical).
- A small data/reset utility can live here or in an overflow menu; it must require confirmation.

### Patrol Check-In
- Guard selector, remembering the last guard on the device; ability to switch guards.
- Primary flow: open camera scanner, detect the QR payload, show a confirmation panel with site, guard, timestamp, and location status, then choose status and optional notes, capture location, and save.
- Camera: request camera permission, show a clear denied-state with instructions, and always offer manual entry. If live camera is unreliable in the Android WebView, offer a Capacitor Camera photo fallback and decode the image; the manual path is the guaranteed fallback.
- Manual fallback: searchable site list or manual gate-code entry, plus guard, status, notes, and location.
- Location: attempt GPS on check-in. If GPS is denied, unavailable, or too inaccurate, offer a manual location label/note. A check-in must not be blocked by GPS failure.
- Status choices: ALL_CLEAR (default), INCIDENT, RELIEF_LATE. Require a note for INCIDENT/RELIEF_LATE. Show a duplicate warning for the same guard/site within 2 minutes.
- After saving: clear success confirmation with time, site, guard, status, and location method; offer "Scan next" and "View dashboard". Keep the flow fast for repeated scans.
- All writes happen locally and immediately. The app should remain usable in airplane mode and after being killed and reopened.

### Morning Report
- Filters: client or individual site, report period (today, last night/20:00–06:00, custom date range, or last 24 hours).
- Branded header: AskariPulse logo/brand, PSO/company name, client name, site(s), report period, generated time, and an offline/local-report note.
- Summary: total check-ins, unique guards, incidents, late reliefs, expected vs logged vs missed where computable, and coverage percentage.
- Details: time, guard, badge, status, location (GPS/manual), and notes.
- Exceptions: incidents and late reliefs highlighted; no-check-in/overdue items where relevant.
- Actions: Copy for WhatsApp (plain-text, WhatsApp-friendly formatting), and Print/PDF. On Android, generate a PDF on-device and save/share it; on web, use print styles and browser download/print as fallback.
- Empty state: clear message that there are no logs for the selection, without a fake report.
- The report must match the underlying logs. QA will reconcile totals line by line.

## 8. QR design and printing
- Payload format: `AP1|<gateCode>`, with AP1 as a version prefix for future parsing changes.
- Gate codes are unique, randomly generated, and use an unambiguous alphabet (avoid confusing characters such as I/O/0/1 where practical). The app validates unknown/old payloads with a clear error.
- Print guidance: minimum around 4 cm × 4 cm, quiet zone, high contrast, matte laminate if possible, mounted at scanning height, and tested from a realistic distance. Include the plain gate code underneath for manual entry.
- Download: high-resolution PNG suitable for a label or sign; SVG optional.
- Regenerating a QR creates a new gate code/payload and invalidates older printed signs. Require confirmation and show the new code clearly.
- QA will scan printed/displayed codes with a second phone's camera and with the app itself.

## 9. Offline, data safety, and privacy
- No network calls in v1. The app must work in airplane mode after initial load.
- Local writes use IndexedDB transactions where possible; the UI should only show success after the write completes.
- Provide JSON export of sites, guards, and logs, and a guarded import/restore flow. Import must validate schema/version and should not silently overwrite without confirmation.
- Uganda/Android device lock is the baseline protection. IndexedDB is not encrypted by the app in v1; this is a known limitation. Android backup behaviour and Play Store data-safety should be reviewed before release.
- Device clock can be wrong. The app stores UTC but displays local time; a future timestamp warning is enough for v1.
- Logs contain guard and location data. Keep the app local, avoid unnecessary collection, and include a simple privacy note in the release checklist.

## 10. Android packaging and release
- Capacitor Android project generated from the web build; app name AskariPulse; package name proposed as `com.askaripulse.app` (must be decided before publish because it cannot be changed later on Play Store).
- Permissions: camera and fine/coarse location as required. Do not request background location because v1 has no background tracking.
- Custom app icon (adaptive and legacy icons) and custom splash screen, plus Android light/status-bar styling.
- Build a debug APK for device testing, then a signed release AAB for Play Store using a safely backed-up keystore. Never commit secrets.
- RELEASE_CHECKLIST.md must cover: version bump, typecheck/lint/build/tests, clean web build, Android sync, device/emulator install, permissions, QR scan/manual fallback, GPS denial, offline/kill/restore, morning report copy/PDF, icons/splash, release signing, .aab output, Play Console listing/data safety/privacy, and a real-device smoke test before upload.
- No Play Store upload without Founder approval.

## 11. Testing and QA approach
- Unit/component-level: gate-code uniqueness and QR payload round-trip; payload validation; form validation; shift/date boundaries; compliance maths; duplicate warning; report totals and exceptions; export/import validation.
- Integration: create/edit site, generate/print/download QR, scan and manual check-in, GPS denied/manual fallback, persistence after reload/restart, dashboard accuracy, report reconciliation.
- Device/manual: real Android device preferred over emulator for camera/GPS. Test low-end device if available, airplane mode, background/foreground, clock/date/timezone, screen size/font scaling, and print/PDF output.
- QA is read-only: QA will not edit app code. QA returns a clear PASS/FAIL list with evidence and reproduction steps. The build gate is typecheck + production build with zero errors.
- Accessibility and usability: tap target size, contrast, status not relying on colour alone, readable font scaling, clear error and permission messages.

## 12. Assumptions and decisions for Founder approval
1. One QR/gate per site in v1; multiple gates/posts per site later.
2. No login/accounts in v1. Guard roster plus device selection.
3. Single-device data. A morning report reflects the logs on that device. Multi-device sync/consolidated reporting is a later phase.
4. Night shift defaults to 20:00–06:00 Africa/Kampala.
5. Branding: clean security-grade navy and emerald theme with a crisp AskariPulse shield/pulse mark. Client-specific logos/colours remain a later option unless assets are supplied now.
6. PDF export uses on-device jsPDF plus Capacitor share/save on Android, with web print fallback.
7. Package name is `com.askaripulse.app`.
8. Seed data is fictional demo data. A one-click "Seed Sample Night Logs" action must be available in Settings/Dashboard so the Morning Report can be tested immediately.
9. IndexedDB is not encrypted by the app in v1; device lock is the baseline protection. This is a known limitation to carry into release review.

## 13. Future expansions
- Armory: assets/items, quantities, check-in/out, custody, discrepancies, links to guards/sites.
- Guard Payroll: shifts, rates, overtime, allowances, payslips, audit-friendly exports.
- Later: multi-gate sites, guard rotas/assignments, supervisor approvals, cloud sync/accounts, maps, analytics, and multi-device reports.
- Preserve log immutability and schemaVersion so historical reports remain reproducible.