# Technical and design review

Findings were cross-checked against the track listing, the claim form, MWA and CoinGecko documentation.

- **Judge wallets and hosting.** An on-chain Memo needs a funded fee payer. A clean test must include a wallet with zero devnet SOL. Time-box testing a narrowly scoped sponsored Memo and check wallet capabilities. The APK needs a reachable HTTPS backend and durable receipt data. APK acceptance comes before polish.
- **CoinGecko boundaries.** Empty candles can be forward-filled, and a candle containing an as-of cutoff can include trades after the cutoff. Exclude forward-filled bars from scoring and require complete bars inside the evaluation window. Verify timestamp encoding on the first real response.
- **Schedule.** A structured publisher, a small real historical import, and an installed APK are the first slice. Keep one opt-in Telegram connector as the primary live-source goal, with in-app publication as a demonstrable live path if the connector slips. Cut continuous refresh and generalized AI extraction first.
- **Reporting and capital.** Keep live and imported cohorts split, show denominators and use stable as-of inputs. Preserve a cash-capped simulation before calling the result a portfolio. If it slips, report per-call hypothetical returns and defer the capital claim. Preserve ambiguous outcomes and realized legs. A pessimistic bound is a later option when both possible paths can actually be modeled.
- **Deadline.** The official claim form and its confirmation both specify December 15 at 23:59 UTC.

The next decisions requiring evidence are wallet compatibility for sponsored signing, actual pool coverage and timestamp conventions, observed call formats, and a reachable deployment. No credentials belong in this document.
