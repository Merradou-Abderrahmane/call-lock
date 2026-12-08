# Call Lock

Follow Solana spot analysts, replay each call against real market data, and see the hypothetical result of applying a consistent portfolio policy. Analysts can also publish a wallet-signed call and share it from Android.

The first dependency-free spot replay engine is in `packages/scoring`. Run `npm test` with Node 22. The build plan tracks the remaining integrations and release gates.

## Setup

Use Node.js 22 LTS and Android Studio with an Android emulator or physical Android device. Keep the official scaffold under `mobile/`. If the scaffold is missing, run `npx solana-mobile@latest create mobile --template expo-kit-wallet` from the repository root. Follow the template's setup instructions and first test MWA connect and sign with a compatible wallet.

Copy `.env.example` to the backend's local environment when that service is created. Put only the public backend URL in Expo public configuration.

## How CoinGecko API is used

The backend will fetch historical candles and, when available, trade prints for a specific Solana pool to evaluate entry, targets, stops and expiry. Profiles and reports use the same persisted results. CoinGecko API keys stay server-side.

## How Solana Mobile is used

The Android app will use MWA to authorize an account and sign a devnet Memo transaction that commits to the published call. The backend verifies the confirmed transaction. Android share sends call cards and PNG reports to other apps.

[Build plan](docs/BUILD_PLAN.md) · [Scoring policy](docs/SCORING.md) · [Claude review brief](docs/CLAUDE_REVIEW.md)
