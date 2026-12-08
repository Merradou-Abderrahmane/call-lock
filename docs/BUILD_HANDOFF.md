# Implementation handoff

## Android implementation branch

**Branch** `build/android-apk`

**Scope** Official Expo scaffold, install dependencies, apply the existing Android overlay, and verify the share, wallet and replay paths from an Android build. Read AGENTS.md, docs/ANDROID.md and docs/SCORING.md first. Review the API contract and existing tests so Android error and pending states remain accurate.

1. Generate `mobile/` through the official Solana Mobile CLI. Retain the template history or record the command, template and version in the PR. Use the existing overlay installer and integrate fixes into the source overlay so a fresh scaffold stays reproducible.
2. Verify the default route and cold/warm share intake. Keep the dark DM Sans interface, immutable call preview, explicit devnet status, CoinGecko attribution, and accessible replay controls.
3. Run the template's TypeScript and lint commands, repo tests, and the strongest available Android build. Report the build format and explicitly distinguish installed-device checks from compilation.
4. Verify a funded test wallet first. Test sponsored signing only after that works and coordinate any server changes before editing fees or transaction verification.
5. Open a draft PR under Merradou-Abderrahmane. Check the configured author. Use a clean commit message with no automated co-author trailer, product watermark or promotional footer. Preserve third-party notices.

## Parallel review and backend

The Android implementation branch owns `mobile/`, `mobile-overlay/` and the scaffold installer. The parallel work owns `server/`, `packages/scoring/` and the smoke tests. Coordinate dependency and wire-format changes in the PR before revising the contract.

Acceptance is a clean APK that imports, presents, signs and replays a real call with market evidence. Current local tests use mocked network providers. Never report an emulator, APK, wallet or CoinGecko check as passed without observing it.
