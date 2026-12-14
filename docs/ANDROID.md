# Android app

## Scaffold and run

The app lives in `mobile/`. It started from the official Solana Mobile `expo-kit-wallet` template (solana-mobile CLI 0.6.0), and the Call Lock screens are in `mobile/src/features/`. To run it:

```bash
cd mobile
npm install
npx expo run:android
```

Checks from `mobile/`: `npx tsc --noEmit`, `npm run lint:check`, `npm run format:check`, `npm run android:build` (Expo prebuild) and `npx expo export --platform android` for the production Hermes bundle. Prebuild writes `mobile/android/`, which stays untracked.

Put `EXPO_PUBLIC_API_URL` in `mobile/.env`. Use your reachable HTTPS API for installable builds. Start the backend from the repo root and use the server-side `COINGECKO_API_KEY`, `SOLANA_DEVNET_RPC_URL` and `CALL_LOCK_DB` settings. Set `HOST=0.0.0.0` on a hosted service with HTTPS termination.

## First installed test

1. Install the APK on a fresh Android emulator or device with a compatible MWA wallet. For the currently implemented path, fund the test wallet on devnet.
2. From another Android app, share plain text containing a Solana mint, `Entry: 100–105`, `TP1: 110`, `TP2: 118` and `SL: 92`. Verify cold and warm start. Paste and manual fields remain available for shared post URLs.
3. Connect and review the mint, pool, levels and duration. Reject one signature request, then retry and approve. The receipt should become verified after RPC confirms the exact Memo. Verify recovery from a pending signature without re-signing.
4. Load the market replay. Verify waiting, data-gap and returned candle states and check the attribution. On a call with completed candles, drag the timeline and use Earlier and Later to confirm the selected close.
5. Share the receipt and confirm the explorer link opens on devnet. A judge-facing release also needs an APK that opens without Metro and either tested sponsorship or an explicit funded-wallet setup.

The UI uses dark surfaces, DM Sans, a blue accent, explicit signature status and chart scrubbing. This slice uses Expo Sharing's documented inbound Android support and a lightweight SVG chart. PNG reports and background notifications remain release work.
