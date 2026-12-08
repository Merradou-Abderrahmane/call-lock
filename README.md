# Call Lock

Follow Solana spot analysts, replay each call against real market data, and see the hypothetical result of applying a consistent portfolio policy. Analysts can also publish a wallet-signed call and share it from Android.

The first slice contains a Node/SQLite API, a deterministic replay engine and an Expo source overlay for Android share intake, call review, Memo signing and replay. The API tests use injected market and RPC responses. No live market results or wallet confirmations come from those fixtures.

## Setup

Use Node.js 22 and copy `.env.example` to `.env`. Set the CoinGecko key in that server file and run `npm start`. Run the local engine and HTTP tests with `npm test`.

For Android, follow [the scaffold and install checklist](docs/ANDROID.md). The source overlay requires a successful run of the official CLI. Expo Go cannot exercise MWA. Deployment requires a public HTTPS API with a durable SQLite file and an Android build with the corresponding `EXPO_PUBLIC_API_URL`.

## How CoinGecko API is used

The backend resolves a Solana mint to a CoinGecko pool at preparation time and replays complete, nonempty USD hourly closes from that pool. The current close-only model skips partial bars and preserves data-gap outcomes. CoinGecko API keys stay server-side.

## How Solana Mobile is used

The Android source uses MWA to authorize an account and submit a devnet Memo committing to the call. The backend checks the signature, signer and exact Memo against the confirmed devnet transaction before publishing. Android Share accepts call text and shares the signed receipt.

[Build plan](docs/BUILD_PLAN.md) · [Scoring policy](docs/SCORING.md) · [Claude review brief](docs/CLAUDE_REVIEW.md)
