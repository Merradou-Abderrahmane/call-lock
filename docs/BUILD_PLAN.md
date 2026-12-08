# Build plan

## Deliverable

Native Seeker-track Android app that follows a source, evaluates Solana spot calls with CoinGecko, shares a profile performance PNG and publishes a devnet MWA-verified call. Working title is Call Lock. Solo build, December 8–15, 2026.

## Scope and order

- [x] Initialize Git and define rules, scoring, release gates and review brief.
- [x] Start deterministic spot replay for ordered observations, including partial targets and explicit evidence gaps.
- [x] Dec 8. Submit the Analyst access form and verify the registration confirmation.
- [x] Dec 8. Complete independent Claude review and incorporate checked findings.
- [ ] Dec 8–9. Verify official Expo scaffold and a standalone APK. Deploy the first HTTPS backend, perform a key-backed CoinGecko request for one real settled call, and confirm a devnet Memo from the APK. Test a wallet with zero devnet SOL. Time-box server fee sponsorship and document a funded test-wallet setup for an on-chain fallback.
- [ ] Dec 9–10. Connect the evaluator to real market evidence, build portfolio replay and add one normalized historical importer. Keep SQLite on a durable volume. Verify candle boundaries and market coverage with actual data. Validate one documented call format.
- [ ] Dec 11. Add one opt-in Telegram webhook for live capture. Provide add-source history settings and separate live and imported cohorts. Ship on-demand refresh through the shared evaluator. Background refresh is conditional on the first APK passing acceptance.
- [ ] Dec 12. Build follow, profile, call replay and verified publishing. Use the official MWA template. Confirm the same canonical policy and market context used by the backend before signing.
- [ ] Dec 13. Build Android PNG export for Week, Month and All tracked time with attribution. Verify signing from a clean APK and test no wallet, rejection and backend failure.
- [ ] Dec 14. Freeze, record the demo and take three screenshots. Publish the public repo and attach the installable APK to a release. Finish reproducible setup and link the APK and video.
- [ ] Dec 15. Verify public links and submit before 23:59 UTC. Treat this date as buffer.

## Boundaries

One live source adapter, one historical import, one policy, one portfolio configuration, one export layout. Selected X accounts are a stretch connector. Use a stable source adapter interface so Python tools or another ingestion service can supply the same validated records later. Start with a structured form and support one documented call format. No automated trading.

If source access slips, live signed publication can carry the demo while the sourced history remains explicitly imported. If cash-capped accounting slips, report per-call simulated returns and hold the portfolio claim.

For fee sponsorship, only support a server-created Memo with an expiring nonce, a fixed sponsored payer and the expected analyst signer. Validate the exact message and authorization before co-signing, rate-limit sponsorship, and verify the resulting signature and cluster before counting it. This requires an installed-wallet capability check.

## Verified bootstrap status

The official CLI command failed to resolve `registry.npmjs.org` in the working session. Run the documented scaffold command in an npm-enabled shell. A clean installation, MWA signing and the CoinGecko proxy request are still acceptance gates.

## Demo

Follow a source, open a market-backed historical call, replay a partial target and a stop or expiry, inspect the paper equity and share a weekly image. Then publish a fresh call through MWA and show the confirmed commitment before sharing to Android. Use a real settled example for replay and an explicitly labeled devnet signed example.

Official references

- Track listing and API form: https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data/
- CoinGecko pool OHLCV: https://docs.coingecko.com/reference/pool-ohlcv-contract-address
- Solana Mobile: https://docs.solanamobile.com/get-started/react-native/quickstart
- Memo Program: https://www.solana-program.com/docs/memo
