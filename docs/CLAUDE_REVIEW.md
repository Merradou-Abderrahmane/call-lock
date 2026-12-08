# Claude Code handoff

Review this plan independently before implementing. The user is a solo full-stack developer in Morocco building for the Superteam × CoinGecko Long Tail Seeker Mobile track by December 15, 2026 at 23:59 UTC. Read AGENTS.md, docs/BUILD_PLAN.md, and docs/SCORING.md. The product follows Solana spot analysts, separates live captures from historical imports, scores calls using CoinGecko market data, models paper results, exports a phone-shareable PNG, and lets opt-in analysts commit call terms through MWA on devnet.

Review in read-only mode first. Return prioritized findings with concrete alternatives, then propose a first implementation slice that can be verified on an Android APK. Identify which decisions depend on live sample evidence.

1. Challenge scoring for absent or vague deadlines, no stop, invalid levels, multiple targets, intrabar ambiguity, stale bars and data gaps. Propose unambiguous default fills, expiry marks and accounting treatment for ambiguity.
2. Check whether imported-history bias, archived snapshots, late edits and report denominators can mislead. Specify the minimum provenance and as-of rules.
3. Cross-check the official Expo template and MWA Memo path, Android release APK and PNG share flow, CoinGecko pool granularity and key placement. Flag blockers and likely schedule slips.
4. Pressure-test the solo schedule. Name the features to cut first while keeping live capture, CoinGecko scoring and an actual wallet signature demonstrable. Identify any unnecessary infrastructure.
5. Give a go/no-go checklist for the first vertical slice and cite official docs where a decision depends on API behavior. Distinguish verified facts from assumptions.

## Review completed December 8, 2026

[Claude conversation](https://claude.ai/chat/d361b897-d438-4c0f-99be-79cdea9efee1)

The terminal session was signed out. The independent review ran in Claude on the web. Findings cross-checked against the track listing, the claim form, MWA and CoinGecko documentation:

- **Judge wallets and hosting.** An on-chain Memo needs a funded fee payer. A clean test must include a wallet with zero devnet SOL. Time-box testing a narrowly scoped sponsored Memo and check wallet capabilities. The APK needs a reachable HTTPS backend and durable receipt data. APK acceptance comes before polish.
- **CoinGecko boundaries.** Empty candles can be forward-filled, and a candle containing an as-of cutoff can include trades after the cutoff. Exclude forward-filled bars from scoring and require complete bars inside the evaluation window. Verify timestamp encoding on the first real response.
- **Schedule.** A structured publisher, a small real historical import, and an installed APK are the first slice. Keep one opt-in Telegram connector as the primary live-source goal, with in-app publication as a demonstrable live path if the connector slips. Cut continuous refresh and generalized AI extraction first.
- **Reporting and capital.** Keep live and imported cohorts split, show denominators and use stable as-of inputs. Preserve a cash-capped simulation before calling the result a portfolio. If it slips, report per-call hypothetical returns and defer the capital claim. Preserve ambiguous outcomes and realized legs. A pessimistic bound is a later option when both possible paths can actually be modeled.
- **Deadline.** The official claim form and its confirmation both specify December 15 at 23:59 UTC.

The next decisions requiring evidence are wallet compatibility for sponsored signing, actual pool coverage and timestamp conventions, observed call formats, and a reachable deployment. No credentials belong in this document.
