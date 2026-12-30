# HANDOFF.md

## v5.2.1

- Fixed horizontal overflow on Add/Edit Site (SiteForm.tsx grid layout, index.css container overflow with `overflow-x-hidden max-w-full`)
- Fixed QR PNG centering & Share/Save reliability (QrView.tsx canvas centering with explicit `qrX` calculation, Documents directory writes via `@capacitor/filesystem`, `@capacitor/share` triggers, and browser download fallback)
- Bumped version to 5.2.1 (`brand.ts`, `package.json`, `android/app/build.gradle` - versionCode 521, versionName "5.2.1")
- Build: `npm run build` passed
- Tests: `npx vitest run` - 254 passed
- Capacitor sync: `npx cap sync` completed
