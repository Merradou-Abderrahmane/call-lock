# Android first slice

## Scaffold and run

`mobile/` is committed. It was generated with solana-mobile CLI 0.6.0 from the official `expo-kit-wallet` template (github.com/solana-mobile/templates at `44efac78`), and the overlay is applied. To work on it, install and run from `mobile/`:

```bash
cd mobile
npm install
npx expo run:android
```

Edit the Call Lock screens in `mobile-overlay/`, not in `mobile/src`, then reapply with `node scripts/install-mobile-overlay.mjs mobile`. The installer is idempotent. It copies the overlay, redirects the template home route to Call Lock, adds a Call Lock tab first and hides the redirecting Wallet tab, sets the MWA identity to `Call Lock` (`calllock://call-lock`), sets the app name, slug and `calllock` scheme, adds the Android `text/*` share filter, and formats the files it rewrites with the scaffold's Prettier. It stops with a message if the scaffold no longer matches what it patches. Devnet is the template's default cluster.

To regenerate the scaffold from scratch:

```bash
npx solana-mobile@latest create mobile --template expo-kit-wallet --skip-git
node scripts/install-mobile-overlay.mjs mobile
cd mobile
npx expo install expo-sharing expo-secure-store expo-haptics expo-font react-native-svg @expo-google-fonts/dm-sans
```

If the CLI cannot download the template, clone github.com/solana-mobile/templates with git and pass `<clone>/mobile/expo-kit-wallet` as `--template`. Restore the template's `.gitignore`, which the CLI does not copy. If `expo install` cannot reach the Expo API, run it with `EXPO_OFFLINE=1` to resolve versions from the installed SDK. If the generated layout has several index routes, the overlay command lists the candidates. Supply the correct path relative to `mobile` as its final argument.

Checks from `mobile/`: `npx tsc --noEmit`, `npm run lint:check`, `npm run format:check`, `npm run android:build` (Expo prebuild) and `npx expo export --platform android` for the production Hermes bundle. Prebuild writes `mobile/android/`, which stays untracked.

Put `EXPO_PUBLIC_API_URL` in `mobile/.env`. Use your reachable HTTPS API for installable builds. Start the backend from the repo root and use the server-side `COINGECKO_API_KEY`, `SOLANA_DEVNET_RPC_URL` and `CALL_LOCK_DB` settings. Set `HOST=0.0.0.0` on a hosted service with HTTPS termination.

## First installed test

1. Install the APK on a fresh Android emulator or device with a compatible MWA wallet. For the currently implemented path, fund the test wallet on devnet.
2. From another Android app, share plain text containing a Solana mint, `Entry: 100–105`, `TP1: 110`, `TP2: 118` and `SL: 92`. Verify cold and warm start. Paste and manual fields remain available for shared post URLs.
3. Connect and review the mint, pool, levels and duration. Reject one signature request, then retry and approve. The receipt should become verified after RPC confirms the exact Memo. Verify recovery from a pending signature without re-signing.
4. Load the market replay. Verify waiting, data-gap and returned candle states and check the attribution. On a call with completed candles, drag the timeline and use Earlier and Later to confirm the selected close.
5. Share the receipt and confirm the explorer link opens on devnet. A judge-facing release also needs an APK that opens without Metro and either tested sponsorship or an explicit funded-wallet setup.

The UI uses dark surfaces, DM Sans, a blue accent, explicit signature status and chart scrubbing. This slice uses Expo Sharing's documented inbound Android support and a lightweight SVG chart. PNG reports and background notifications remain release work.
