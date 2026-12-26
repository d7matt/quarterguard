# AskariPulse — Release Checklist (v1)

## V1.5 Field Acceptance Test Matrix (Wave 3B)
1. **Cold GPS Fix**: Verify 90s countdown provides a fix from cold start on real device (outdoors).
2. **Reboot Persistence**: Perform offline scan -> reboot device -> verify log persistence in History/Report.
3. **Mock-Location Detection**: Use "Fake GPS" app; verify `isMock` flag is detected and scan is rejected/flagged.
4. **Tamper Rejection**: Import a shift JSON with a single character changed; verify `EVENT_ALTERED` quarantine.
5. **Multi-Phone Merge**: Import 2 separate shift files from different devices; verify 100% deduplication of overlapping events.
6. **Report Isolation**: Verify Client Report DTO contains ZERO guard names or internal notes (Director view ONLY).

## Kampala 14-Day Pilot Onboarding Checklist
- **Sticker Print Specs**: 100mm x 100mm UV-laminated PVC/vinyl (weatherproof).
- **QR Specs**: Error Correction Level H (High) for damaged-sticker resilience.
- **Site Setup**: 10-fix median GPS registration at each post before pilot launch.
- **Supervisor Training**: 
	- Enrolment QR flow (Manager -> Supervisor).
	- Nightly "Send Night Log" ritual.
- **Director Audit**: Day-7 review of Director Exception-First reports vs. Client summary.

## Pre-release gates
1. Version bump: bump `version` in package.json and Android versionCode/versionName.
2. Run `npm run typecheck` (zero errors).
3. Run `npm run lint` (no errors).
4. Run `npm test` (all pass).
5. Run `npm run build` (clean web build, zero errors).
6. `npx cap sync android`.
7. Verify app name "AskariPulse" and package `com.askaripulse.app` in capacitor.config.ts and Android manifest.

## Device/emulator smoke test
8. Install debug build on a real Android device (preferred) and/or emulator.
9. Launch app, confirm tabs, check-in flows, dashboard, report work.
10. Confirm offline: airplane mode after launch; app still works; writes persist.
11. Kill and reopen app; data restored.
12. Test camera scan: grant permission; scan QR; denied permission falls back to manual.
13. Test GPS: grant fine/coarse; denied/unavailable falls back to manual location label.
14. Confirm no background location permission requested.
15. Test report Copy for WhatsApp and PDF generation/share on device.
16. Verify icons and splash screen display (no default Capacitor artifacts).
17. Test screen sizes and font scaling.

## Signing and AAB
18. Generate release keystore; store safely (backup off-device, never commit).
19. Configure signing in Android Gradle (keystore path via local properties/env, not committed).
20. Build signed release AAB: `./gradlew bundleRelease` (or Android Studio).
21. Verify .aab output location and install test if possible.

## Play Console
22. Create app listing: title, short/full description, screenshots, icon, feature graphic.
23. Complete Data Safety form: local-only data, no collection/sharing; note IndexedDB not encrypted (device lock baseline).
24. Privacy policy URL (simple note: local-only, no accounts, no cloud sync).
25. Content rating questionnaire.
26. Target audience and pricing (free).
27. Upload AAB to internal testing track; run pre-launch report.

## Founder approval gate
28. Do NOT upload to production or public tracks without explicit Founder approval.
29. Archive keystore backup confirmation and release notes.
30. Record final QA PASS/FAIL evidence.

## Known limitations (carry into review)
- IndexedDB not encrypted by app in v1; device lock is baseline.
- Single-device data; no cloud sync.
- Compliance model is v1 approximation.
- No background location tracking.
