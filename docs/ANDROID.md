# Android first slice

## Scaffold and run

From the repository root in a shell with npm access:

```powershell
npx solana-mobile@latest create mobile --template expo-kit-wallet
node scripts/install-mobile-overlay.mjs mobile
cd mobile
npx expo install expo-sharing expo-secure-store expo-haptics expo-font react-native-svg @expo-google-fonts/dm-sans
npx expo run:android
```

If the generated layout has several index routes, the overlay command lists the candidates. Supply the correct path relative to `mobile` as its final argument. The overlay replaces the generated home screen with a redirect to Call Lock and preserves the generated wallet provider. Check the template's wallet identity configuration and set its display name to Call Lock. Select its Devnet network.

Put `EXPO_PUBLIC_API_URL` in `mobile/.env`. Use your reachable HTTPS API for installable builds. Start the backend from the repo root and use the server-side `COINGECKO_API_KEY`, `SOLANA_DEVNET_RPC_URL` and `CALL_LOCK_DB` settings. Set `HOST=0.0.0.0` on a hosted service with HTTPS termination.

## First installed test

1. Install the APK on a fresh Android emulator or device with a compatible MWA wallet. For the currently implemented path, fund the test wallet on devnet.
2. From another Android app, share plain text containing a Solana mint, `Entry: 100–105`, `TP1: 110`, `TP2: 118` and `SL: 92`. Verify cold and warm start. Paste and manual fields remain available for shared post URLs.
3. Connect and review the mint, pool, levels and duration. Reject one signature request, then retry and approve. The receipt should become verified after RPC confirms the exact Memo. Verify recovery from a pending signature without re-signing.
4. Load the market replay. Verify waiting, data-gap and returned candle states and check the attribution. On a call with completed candles, drag the timeline and use Earlier and Later to confirm the selected close.
5. Share the receipt and confirm the explorer link opens on devnet. A judge-facing release also needs an APK that opens without Metro and either tested sponsorship or an explicit funded-wallet setup.

UI review from the original Claude discussion informed the dark surfaces, DM Sans, blue accent, signature status and chart scrubbing. This slice uses Expo Sharing's documented inbound Android support and a lightweight SVG chart. PNG reports and background notifications remain release work.
