# AskariPulse — Phased Checklist (v0.2 approved)

Status: Approved by the Founder on 24 Dec 2026. No app code has been written yet.
Legend: @backend = data/logic, @frontend = UI/screens, @mobile = Android packaging, @qa = read-only testing.
Every phase ends with a build gate: typecheck + production build with zero errors, plus a short smoke test.
Agents must read SPEC.md and this file before starting, finish only their assigned tasks, and append what they built to HANDOFF.md. QA does not edit code.

## Phase 0 — Foundations and approvals
Goal: a running app shell and clean foundation before feature work.

- [ ] F-01 — @frontend — Scaffold Vite + React + TypeScript strict + Tailwind CSS v4 (`@import "tailwindcss";` and `@tailwindcss/postcss` in PostCSS). Add app shell, four-tab bottom navigation, responsive mobile-first layout, branding constants, and safe-area handling. Acceptance: dev server runs, tabs switch, production build has zero errors.
- [ ] B-01 — @backend — Define TypeScript types for Site, Guard, and Check-In Log; create a thin IndexedDB storage service/repository layer (Dexie proposed) with repositories for sites, guards, and logs; add Vitest setup for pure logic. Acceptance: types compile; repositories can write/read smoke-test data; app UI does not call raw IndexedDB.
- [ ] QA-01 — @qa — Baseline check: typecheck, production build, dev server, tab navigation, and console errors. Record PASS/FAIL with evidence. No edits.

Exit criteria: app shell loads, four tabs work, build is clean, data layer smoke test passes.

## Phase 1 — Sites, QR codes, and demo seed data
Goal: create and manage sites, generate unique printable gate QR codes, and have realistic demo data on first launch.

- [ ] B-02 — @backend — Implement Site and Guard CRUD with validation (required fields, interval 5–1440 minutes, unique badge/force ID, unique gate code), activate/deactivate, and first-launch seed of six fictional Ugandan sites (Ntinda, Namanve, Kololo, Buziga, Kyadondo, Lubowa) plus 6–8 guards including one supervisor. Add a guarded reset utility that clears data and the seed flag. Add a one-click "Seed Sample Night Logs" action that creates realistic sample logs using seeded sites/guards without overwriting real logs. Acceptance: seed runs once and does not overwrite existing data; validation rejects bad input; reload preserves data; reset clears cleanly; sample logs are idempotent and clearly marked.
- [ ] B-03 — @backend — Implement QR service: generate unique gate codes and `AP1|<gateCode>` payloads, create/render QR images, parse and validate payloads, and handle regeneration with a new code. Add unit tests for uniqueness, round-trip, invalid/old payloads, and version handling. Acceptance: tests pass; generated codes never collide in the seed; payload resolves to the correct site.
- [ ] F-04 — @frontend — Build Sites & QR screen: site list, add/edit form with validation, active state, and QR view with large QR, site/client details, gate code, Print, Download PNG, and Regenerate QR (confirmation warning). Include a small guarded reset/backup utility if placed here. Acceptance: create/edit works; QR prints and downloads; regeneration invalidates the old code with confirmation; desktop manual/print paths work.
- [ ] QA-02 — @qa — Test seed-once behaviour, CRUD/validation, QR scanning with a second device camera and the app, print output, PNG download, regeneration, persistence after reload/restart, and reset. Verify QR print size/quiet zone and that the plain gate code is usable. Return PASS/FAIL with evidence.

Exit criteria: sites can be created/edited; every site has a unique QR; QR can be printed/downloaded and scanned; demo data appears on first launch only.

## Phase 2 — Patrol check-in and dashboard
Goal: fast, reliable offline check-ins and a useful live compliance view.

- [ ] B-04 — @backend — Implement check-in log creation/validation, duplicate warning logic (same guard/site within 2 minutes), GPS capture helper (permission, error/timeout handling), and compliance functions for a night shift (expected/logged/missed, due/overdue/no-check-in, overall average). Add unit tests for shift boundaries, intervals, multiple logs, and incidents/late reliefs counting as coverage but flagged. Acceptance: logs persist with UTC timestamp and GPS/manual location; compliance maths passes tests; invalid site/guard/time is rejected.
- [ ] F-05 — @frontend — Build Patrol Check-In screen: guard selector with last-guard memory, camera QR scanner with clear permission/denied states, photo fallback if needed, manual site-select/manual gate-code fallback, confirmation panel, status choices (ALL_CLEAR/INCIDENT/RELIEF_LATE), required notes for incident/late, GPS attempt with manual location fallback, duplicate warning, save success, “Scan next”/“View dashboard”. Acceptance: QR and manual flows log correctly; GPS denial never blocks check-in; offline and kill/restore work; repeated scans are fast.
- [ ] F-06 — @frontend — Build Dashboard: shift status, overall and per-site compliance (expected/logged/missed/last check-in/status), key alerts, recent patrol feed, and a quick check-in action. Acceptance: dashboard reflects saved logs; missed/overdue/no-check-in states are clear; feed shows site/guard/status/time/GPS-vs-manual; loading/empty states are useful.
- [ ] QA-03 — @qa — Test QR scan, manual site select, manual code entry, guard switching, all three statuses, required notes, duplicate warning/override, GPS granted/denied/unavailable, offline operation, app kill/restore, dashboard totals and alerts, and performance during repeated check-ins. Return PASS/FAIL with device details.

Exit criteria: a guard can complete a check-in in under a reasonable gate-flow time on a real device; every log is stored correctly; dashboard matches the logs; offline works.

## Phase 3 — Morning report
Goal: a branded, client-ready report that can be copied to WhatsApp and printed/exported as PDF.

- [ ] B-05 — @backend — Implement report aggregation by client/site and period (today, last night 20:00–06:00, custom range, last 24 hours): totals, unique guards, incidents, late reliefs, coverage where computable, exceptions, and a stable export shape. Add tests for totals, date boundaries, empty periods, and multiple sites under one client. Acceptance: aggregations match manually computed expectations; no logs returns a clean empty result; report shape is stable for UI/PDF.
- [ ] F-07 — @frontend — Build Morning Report: filters, branded header (logo/brand, PSO/company, client, site(s), period, generated time, local/offline note), summary cards, log details, exceptions, empty state, “Copy for WhatsApp”, and Print/PDF. Implement WhatsApp plain-text formatting and on-device PDF (jsPDF plus Capacitor Filesystem/Share on Android; web print/download fallback). Acceptance: copied text contains client, period, totals, incidents/late reliefs, and key log details; PDF opens/prints correctly; copy works on Android/web with a visible fallback; report numbers reconcile with logs.
- [ ] QA-04 — @qa — Reconcile report totals line by line against logs; test client/site filters, last-night boundary, custom ranges, empty data, incidents/late reliefs, WhatsApp copy, PDF/print on web and Android, branding, and long-text/notes layout. Return PASS/FAIL with evidence.

Exit criteria: a supervisor can produce a correct, branded report and share it via WhatsApp or PDF/print; no misleading totals or empty fake reports.

## Phase 4 — Android packaging
Goal: a shippable Android app with correct permissions, branding, and release documentation.

- [ ] M-01 — @mobile — Add Capacitor Android, configure app name/package (proposed `com.askaripulse.app`), sync the web build, and run a debug APK on a real device/emulator. Fix Android WebView issues found during testing. Acceptance: app launches offline, tabs and check-in flows work, no console/crash blockers.
- [ ] M-02 — @mobile — Add camera and fine/coarse location permissions/plugins, manifest entries, runtime permission handling, and denial guidance. Do not request background location. Acceptance: granted flows work; denied flows fall back cleanly to manual check-in; no crashes or silent failures.
- [ ] M-03 — @mobile — Replace default assets with custom adaptive/legacy app icon and splash screen, set app name/theme/status-bar styling, and verify on device. Acceptance: no default Capacitor artifacts; icon/splash display correctly; app identity is correct.
- [ ] M-04 — @mobile — Write RELEASE_CHECKLIST.md covering version bump, clean build/typecheck/tests, Android sync, device smoke tests, permissions, QR/manual/GPS-denied/offline/kill-restore, report copy/PDF, icons/splash, signing/keystore backup, release AAB, Play Console listing/data safety/privacy, and Founder approval gate. Acceptance: checklist is complete, actionable, and honest about unknowns.
- [ ] QA-05 — @qa — Device test matrix: real Android preferred, plus emulator if needed. Test install/launch, permissions, camera scan, manual fallback, GPS denial, offline after launch, kill/restore, report copy/PDF, icons/splash, screen sizes/font scaling, and release build install. Do not edit code. Return PASS/FAIL with device/OS/build details.

Exit criteria: a debug/release build installs and works on a real Android device; permissions and offline behaviour pass; RELEASE_CHECKLIST.md is ready for Founder review.

## Phase 5 — Hardening, QA gate, and release preparation
Goal: a verified build and a clear release decision, without scope creep.

- [ ] B-06 — @backend — Add JSON export/import with schema/version validation and a guarded restore flow; review data safety, Android backup behaviour, privacy notes, and future Armory/Payroll extension points. Acceptance: export includes sites/guards/logs; import validates and confirms before overwriting; corrupted files are rejected.
- [ ] F-08 — @frontend — Fix usability/accessibility issues found in QA: tap targets, contrast, font scaling, error/permission messages, empty states, print/PDF layout, and repeated-scan speed. Do not change data semantics without backend agreement. Acceptance: QA retest passes or issues are documented with owners.
- [ ] QA-06 — @qa — Full regression pass against this checklist: build/typecheck zero errors, seed/data, CRUD/QR, check-in/dashboard, report, Android device/offline, backup/restore, accessibility/usability, and release build. Produce a clear PASS/FAIL list with evidence and reproduction steps. No edits.
- [ ] Boss/Founder — Review QA results, decide on fixes and release readiness, and approve any Play Store upload. Only after approval: build signed AAB, archive keystore, and prepare Play Console submission materials.

Exit criteria: zero unresolved P0/P1 defects; build gate clean; release checklist signed off by Founder; no upload without approval.

## Cross-team rules
- @backend owns data models, storage, seed, QR logic, compliance/report aggregation, and data-validation changes.
- @frontend owns screens, layout, styling, scanner UI, report presentation, and copy/PDF UI integration.
- @mobile owns Capacitor/Android configuration, permissions, native plugins, icons/splash, and release checklist.
- @qa is read-only and reports PASS/FAIL with evidence. QA does not edit code.
- One owner per file area to avoid conflicts. Cross-layer changes require the owner to coordinate and the Boss to confirm.
- Keep code simple, clean, and beginner-friendly. No unnecessary abstractions or scope.
- Before finishing any task, the agent appends what it built, which files it touched, and any assumptions/risks to HANDOFF.md.
- The app builds with zero errors before any task is marked complete.