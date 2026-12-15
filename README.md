<h1 align="center">Call Lock</h1>

<p align="center">
  <b>Who actually calls it right?</b><br>
  A Solana Mobile app that tracks crypto calls from Telegram channels and X accounts, scores every call against real market data from CoinGecko, and ranks the analysts by how often they hit.
</p>

<p align="center">
  <a href="https://github.com/Merradou-Abderrahmane/call-lock/releases/latest/download/call-lock.apk"><img alt="Download the APK" src="https://img.shields.io/badge/Android-Download%20APK-3DDC84?logo=android&logoColor=white"></a>
  <img alt="Solana devnet" src="https://img.shields.io/badge/Solana-devnet-9945FF?logo=solana&logoColor=white">
  <img alt="Data by CoinGecko API" src="https://img.shields.io/badge/Data%20by-CoinGecko%20API-8DC63F">
  <img alt="Expo and React Native" src="https://img.shields.io/badge/Expo-React%20Native-000020?logo=expo&logoColor=white">
</p>

<p align="center">
  <a href="https://youtu.be/z5LeQjrkjiw"><img src="docs/video-cover.jpg" width="640" alt="Watch the 2-minute Call Lock demo on YouTube"></a><br>
  <sub>Watch the 2-minute demo on YouTube</sub>
</p>

<p align="center">
  <img src="docs/screenshots/leaderboard.jpg" width="240" alt="Leaderboard ranking crypto analysts by hit rate">
  <img src="docs/screenshots/profile.jpg" width="240" alt="Analyst profile with calls, hit rate and median peak">
  <img src="docs/screenshots/call-chart.jpg" width="240" alt="One call with its hourly price chart">
</p>

## The problem

Crypto Twitter and Telegram are full of "calls": buy this token, target $X, stop at $Y. Channels post screenshots of their wins and quietly forget the losses. There is no easy way to check whether someone you follow is actually good, or just loud.

Call Lock answers that with numbers. Paste a channel, and it reads the calls that channel already posted, prices each one at the moment it was made, follows it for a fixed window, and gives the analyst a track record anyone can check. No screenshots, no self-reported PnL.

## What it does

- **Follow an analyst.** Add a public Telegram channel or an X account. Past calls show up right away from the channel's public web preview.
- **Score every call.** Each call is priced at the first hourly close after the post, then followed for 7 days (Solana tokens) or 30 days (ticker calls like BTC or ETH). Call Lock records the peak, the deepest drawdown, the result at the end of the window, and whether the target was hit.
- **Rank analysts.** The leaderboard sorts by hit rate, then median peak, then number of scored calls. The top three get medals, and each profile shows its rank.
- **Read calls in any style.** Mints, `$cashtags`, `#hashtags`, plain tickers and Arabic coin names (البيتكوين). Targets written as `target`, `TP`, `الهدف` or 🎯 all count.
- **Lock your own call.** Analysts can commit a call before the move: enter the mint, entry, targets and stop, then sign it with a Solana wallet through Mobile Wallet Adapter. The call becomes a devnet Memo that nobody can edit afterwards.
- **Share from anywhere.** Share an X post link from another app straight into Call Lock, and share an analyst's score or a signed receipt back out.
- **Light and dark themes**, a three-step intro on first launch, and the "Data by CoinGecko API" credit on every screen with market data.

## How it works

```mermaid
flowchart LR
    A[Telegram channel<br>or X account] -->|public posts| B[Call parser]
    B -->|mint or ticker,<br>targets, stop| C[Scoring engine]
    D[CoinGecko API<br>hourly prices] --> C
    C --> E[(SQLite)]
    E --> F[Leaderboard<br>and profiles]
    G[Analyst wallet] -->|MWA signs a<br>devnet Memo| H[Locked call]
    H -->|server checks the<br>confirmed transaction| E
```

The phone never talks to CoinGecko. The Android app calls the Call Lock API, and the API holds the CoinGecko key, fetches prices, scores calls and caches finished windows so the same data isn't paid for twice.

## Screenshots

| First launch | Leaderboard | Profile |
| :---: | :---: | :---: |
| <img src="docs/screenshots/intro.jpg" width="220" alt="Three-step intro on first launch"> | <img src="docs/screenshots/leaderboard.jpg" width="220" alt="Leaderboard"> | <img src="docs/screenshots/profile.jpg" width="220" alt="Analyst profile"> |
| **Call details** | **Lock a call** | **Light theme** |
| <img src="docs/screenshots/call-chart.jpg" width="220" alt="Call chart and original post"> | <img src="docs/screenshots/lock-a-call.jpg" width="220" alt="Lock a spot call form"> | <img src="docs/screenshots/profile-light.jpg" width="220" alt="Profile in the light theme"> |

## Try it

Download [call-lock.apk](https://github.com/Merradou-Abderrahmane/call-lock/releases/latest/download/call-lock.apk) from the latest release and install it on a Solana Seeker or any arm64 Android phone. It uses the hosted API at https://calllock.merradou.com, so there is nothing to set up.

## How CoinGecko API is used

- **Solana tokens:** each called mint is resolved to its main onchain pool with `/onchain/networks/solana/tokens/{mint}/pools`, then scored with hourly candles from `/onchain/networks/solana/pools/{pool}/ohlcv/hour`.
- **Ticker calls:** the ticker is matched through `/search` to the coin with that exact symbol and the best market-cap rank, then scored with hourly prices from `/coins/{id}/market_chart/range`.
- **Scoring rules:** only complete hourly closes count, partial bars are skipped, and data gaps stay gaps instead of being filled in. The model is versioned (`hourly-close-v1`). Details are in the [scoring policy](docs/SCORING.md).
- **Key safety:** the CoinGecko key lives only in the server's environment. It is never in the APK.

## How Solana Mobile is used

- **Mobile Wallet Adapter** authorizes the analyst's wallet and signs a devnet Memo that commits to the call's levels.
- **Server verification:** the API checks the signature, the signer and the exact Memo text against the confirmed devnet transaction before the call is shown as locked.
- **Android Share:** an X post link shared from another app opens that analyst's profile, any other text opens the lock form, and the signed receipt can be shared back out.

## Run it yourself

You need Node.js 22.

```bash
git clone https://github.com/Merradou-Abderrahmane/call-lock.git
cd call-lock
cp .env.example .env   # add your COINGECKO_API_KEY
npm start              # API on http://127.0.0.1:8787
npm test               # scoring engine and API tests
```

The API serves `GET /health`, `GET` and `POST /v1/analysts`, `GET /v1/analysts/:id`, `POST /v1/analysts/:id/refresh` and `POST /v1/analysts/:id/calls`. To host it on a Node.js service that takes a single entry file, bundle `server/main.ts` with esbuild and run the bundle with Node 22.5 or newer.

For the Android app, see [docs/ANDROID.md](docs/ANDROID.md). Set `EXPO_PUBLIC_API_URL` to your API's HTTPS address before building. Expo Go can't run Mobile Wallet Adapter, so use a development or release build.

## Project layout

| Folder | What's inside |
| --- | --- |
| `server/` | Node API, Telegram and X readers, CoinGecko client, SQLite storage |
| `packages/scoring/` | Deterministic call scoring and replay engine |
| `mobile/` | Expo / React Native Android app, built on the Solana Mobile template |
| `scripts/` | Android emulator and wallet checks |
| `.github/workflows/` | APK builds, emulator tests and the release |

## Where it can go next

- **Alerts** when a followed analyst posts a new call.
- **Weekly report cards** shared as images, with the CoinGecko credit.
- **More sources** such as Discord servers.
- **Mainnet locked calls**, so an analyst's signed record follows their wallet.
- **Portfolio replay** that shows what following an analyst with a fixed budget would have returned.

## Built for

The Superteam × CoinGecko Long Tail hackathon, Seeker Mobile Apps track (December 2026).

Market data by [CoinGecko API](https://www.coingecko.com/en/api).
