# Call Lock build rules

Read [the build plan](docs/BUILD_PLAN.md) and [scoring policy](docs/SCORING.md) before editing. Keep the first complete Android flow usable from a clean APK.

- Scaffold mobile with the official Solana Mobile CLI and keep its MWA integration where it fits. Expo + TypeScript, native Android, Material 3 Expressive and DM Sans.
- Prioritize the installed Android path Share → Confirm → Sign → Replay. Verify a readable dark theme, explicit wallet and network states, 48 dp touch targets and accessible replay controls. Background ingestion and notifications follow the clean-APK gate.
- Keep CoinGecko calls behind the backend. Store keys only in server environment variables. Never commit keys, wallet seeds, Expo signing material or private source content. Add linked CoinGecko attribution wherever market data appears, including exported reports.
- Keep extraction, scoring and portfolio accounting separate. Validate normalized data, use UTC times, order events deterministically and preserve source revisions. Version scoring and portfolio rules, and use the same evaluator for replay, profiles, exports and refresh.
- Treat coverage and missing evidence as data. Keep directional calls, predictions and spot plans distinct. Label live captures, imports, signed calls, unknown outcomes and hypothetical results explicitly. Preserve original terms for signed calls and append corrections as new records.
- Identify Solana tokens by mint. Freeze pool and quote denomination per evaluation. Resolve data gaps and same-candle collisions explicitly. Record whether a fill is modeled and keep observed prices separate.
- Use authorized sample data or opt-in feeds for the demo. Keep fixtures out of live metrics. Store labels and provenance for reproducible real examples.
- Validate the signed publication on the server before showing it as verified. Use a canonical payload, domain, cluster and per-call nonce. Require the expected signer and memo in the confirmed transaction. Make ingestion and publication idempotent.
- Make small, traceable changes. Update the build checklist when a milestone is actually verified. Test cases called out in the scoring policy because they control verdicts and simulated balances.
- Use a separate GitHub branch per implementation task and open a draft PR for review. Keep `main` as the shared baseline. Coordinate ownership before editing another task's files.
- Use Abderrahmane Merradou's configured Git identity for project commits. Check the author before pushing. Keep assistant names, generated-by notes, watermarks, promotional links, and automatic co-author or signature trailers out of commits, product surfaces, and public-facing documentation. Keep required CoinGecko attribution and third-party license notices.
- Release acceptance includes a clean install without Metro, MWA approval and cancellation, PNG sharing, live CoinGecko data, a public GitHub repo and linked APK, a demo within three minutes, and 2–4 screenshots.
