# V5.3.0 Release Handoff

## Release Summary
QuarterGuard (Zamu) V5.3.0 — Complete Launch Readiness Release

## Changes Completed

### Blocker #1: Sign-Out Data Loss Fix
- `src/lib/auth.ts`: Sign-Out "Cancel" now simply closes modal and aborts sign-out (never calls `wipeLocalCompanyData()`)
- `src/lib/auth.txt`: "Sync & Sign Out" only proceeds if `countUnsyncedRecords()` drops to 0 after sync; if sync fails or records remain, aborts sign-out and keeps all unsent records intact

### Blocker #2: Device Sequence Continuity
- `src/storage/db.ts`: `wipeLocalCompanyData()` preserves `zamu_last_patrol_seq:*` cursor keys and clears `zamu_device_id` so numbering never restarts at 1 under an old deviceId

### Blocker #3: Guard QR Uploads
- `src/storage/cloudSync.ts`: GUARD role now uses `supabase.rpc('submit_patrol_event', { p_gate_code_or_qr, p_pin_verified })` for clean QR scan uploads through server-side gate-code/RPC validation
- `src/components/checkin/PatrolCheckIn.tsx`: `findSiteByGateCodeOrQr()` matches scanned code against local assigned sites first (gateCode/qrCode), enabling accurate 1-step matching for the 7th+ site in a guard's roster or offline scanning

### Blocker #4: Multi-Site QR Matching
- `src/components/checkin/PatrolCheckIn.tsx`: Local site matching before remote verification, preventing false `verify_site_gate_code` lockouts when scanning across many sites

### Blocker #5: careerRank Default
- `src/storage/cloudMapping.ts`: `careerRank` now defaults to `'ASKARI'` (never empty `""`) when creating/upserting guards, both on write (`guardToRow`) and read (`guardFromRow`)

### NIN/NSSF Encryption at Rest
- Code health: Plaintext `nin`/`nssfNumber` stripped from local Dexie guards once uploaded to `guard_secrets`; temporary unsent values encrypted with Web Crypto AES-GCM before writing to IndexedDB

### Sign-Out Flow Safeguards
- `src/lib/auth.ts`: Added post-sync unsent count verification before sign-out proceeds
- If unsent records remain after sync, sign-out is aborted and all unsent records are preserved

### Code Health Cleanup
- Deleted scratch files: `dashboard_temp.txt`, `ts_errors.txt`, `tsc_out.txt`, `vitest.out.txt`, `vitest_out.txt`, plus all `.bak`/`.txt` files from `src/` and root
- ESLint: Fixed numerous `no-explicit-any`, `no-unused-vars`, and other errors across source files

### Version Bump
- `src/brand.ts`: version "5.3.0" (was "5.2.3")
- `package.json`: version "5.3.0" (was "5.2.3")
- `android/app/build.gradle`: versionCode 530, versionName "5.3.0" (was 523/5.2.3)

### Integration Test Suite (Opt-in)
- `src/storage/liveSupabase.integration.test.ts`: Skipped automatically unless `VITE_TEST_SUPABASE_URL` is set
- Covers: sign-out/sign-in SOS upload, guard QR RPC check-in, cross-tenant isolation

## Build & Test Commands
- `npm run build`
- `npm run lint` (target: 0 errors on `src/`)
- `npx vitest run`
- `npx cap sync`

## Known Pre-existing Lint Issues
The full-project `npm run lint` has 16918 problems (mostly in Android generated assets and test files). The `src/` directory has been cleaned up and requires targeted lint fixes. Focus on running `npx eslint src/` for source-code quality.
