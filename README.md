# Call Lock

Follow Solana call analysts on Telegram and X, log every call they post, and score it against the market. Each analyst gets a profile with a track record: how often their calls reach their targets (or 2x when they name none), the median peak after the call, and how many were in profit when the call's window closed. Analysts can also lock their own call with a wallet-signed devnet Memo and share it from Android.

The repo contains a Node/SQLite API, a deterministic scoring and replay engine, and an Expo Android app. The API tests use injected market, Telegram and RPC responses. No live market results or wallet confirmations come from those fixtures.

## Install

Download the Android APK from the [latest release](https://github.com/Merradou-Abderrahmane/call-lock/releases/latest/download/call-lock.apk) and install it on a Solana Mobile phone or any arm64 Android device. It uses the hosted API at https://calllock.merradou.com, so no setup is needed to try it.

## Analyst profiles

- **Telegram:** add a public channel by handle or `t.me` link. The API reads the channel's public web preview, picks out posts that call a Solana mint or one coin by ticker, and imports them with their post time. Refresh pulls newer posts.
- **X:** add an account, then share or paste a post link. The post time comes from the status id, and the call is logged to that account's profile.
- **Scoring:** the call price is the first complete hourly close after the post. Each Solana token call is followed for 7 days and each ticker call for 30 days, since those are usually swing calls: peak multiple and time to peak, deepest drawdown, and the result at the end of the window. When the post gives entry, targets or a stop, the plan is replayed too. A ticker call (one `$cashtag`, `#hashtag` or headline ticker, or a coin named in Arabic such as البيتكوين) counts when it names a price target (`target`, `TP`, `الهدف`, `🎯`). Its direction comes from the target against the call price, and it hits when an hourly close reaches the zone's near edge inside the window. The model is versioned (`hourly-close-v1`).
- **Leaderboard:** analysts are ranked by hit rate (the stated target, or 2x when no target was given), then median peak, then number of scored calls.

## Setup

Use Node.js 22 and copy `.env.example` to `.env`. Set the CoinGecko key in that server file and run `npm start`. Run the local engine and HTTP tests with `npm test`.

The API answers `GET /health`, `GET/POST /v1/analysts`, `GET /v1/analysts/:id`, `POST /v1/analysts/:id/refresh` and `POST /v1/analysts/:id/calls`. A hosted instance runs at https://calllock.merradou.com. To host it on a Node.js runner that takes a single entry file, bundle `server/main.ts` with esbuild and start the bundle with Node 22.5 or newer.

For Android, follow [the scaffold and install checklist](docs/ANDROID.md). The source overlay requires a successful run of the official CLI. Expo Go cannot exercise MWA. Deployment requires a public HTTPS API with a durable SQLite file and an Android build with the corresponding `EXPO_PUBLIC_API_URL`.

## How CoinGecko API is used

The backend resolves each called Solana mint to its CoinGecko onchain pool (`/onchain/networks/solana/tokens/{mint}/pools`) and reads hourly OHLCV for that pool (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`) to score analyst calls and replay locked calls. Ticker calls resolve through `/search` to the coin with that exact symbol and the best market-cap rank, then read hourly prices from `/coins/{id}/market_chart/range`. Finished windows are cached so a profile refresh doesn't spend the quota twice. The current close-only model skips partial bars and preserves data-gap outcomes. CoinGecko API keys stay server-side and never ship in the APK. Every screen that shows market data carries the linked "Data by CoinGecko API" attribution.

## How Solana Mobile is used

The Android source uses MWA to authorize an account and submit a devnet Memo committing to the call. The backend checks the signature, signer and exact Memo against the confirmed devnet transaction before publishing. Android Share takes an X post link straight into that analyst's profile, accepts any other call text for locking, and shares the signed receipt.

[Build plan](docs/BUILD_PLAN.md) · [Scoring policy](docs/SCORING.md)
