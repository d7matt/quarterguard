# HANDOFF.md

## Completed Tasks for QuarterGuard V5.4.0
- Bumped version to 5.4.0 (versionCode 540, versionName "5.4.0").
- Fix submit_patrol_event RPC Call: 
  - Added gateCodeOrQr and guardPin to CheckInLog.
  - RPC now accepts all 17 parameters.
  - RPC response checks ok === true directly, updates local verificationStatus, and persists to local DB.
- Fix countUnsyncedRecords & Sign-Out Dialog:
  - Verified Dexie `.filter(fn).count()` usage.
  - Implemented 3-choice in-app modal on sign-out for unsent data management.
  - Removed browser confirm/alert.
- Multi-Site Gate QR Resolution: 
  - Stored gateCodeHash on Site records for offline matching.
  - Implemented SHA-256 local hash check before remote RPC.
- Notification & Plugin Fixes:
  - Confirmed MainActivity.java plugin registration order is correct.
  - Updated SOS button text and delivery confirmation logic.
- Visitor/Clock-In RPCs & PIN Lockout:
  - Added visitor sign-out and guard clock-in RPC calls.
  - Updated PIN lockout error messages to "X minutes/hours" format.
- UI Polish & DPPA Consent:
  - Added Uganda Data Protection & Privacy Act (2019) consent screen on login.
  - Updated version in brand.ts and whatsapp.ts.
