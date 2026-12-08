# Claude Code handoff

Review this plan independently before implementing. The user is a solo full-stack developer in Morocco building for the Superteam × CoinGecko Long Tail Seeker Mobile track by December 15, 2026 at 23:59 UTC. Read AGENTS.md, docs/BUILD_PLAN.md, and docs/SCORING.md. The product follows Solana spot analysts, separates live captures from historical imports, scores calls using CoinGecko market data, models paper results, exports a phone-shareable PNG, and lets opt-in analysts commit call terms through MWA on devnet.

Review in read-only mode first. Return prioritized findings with concrete alternatives, then propose a first implementation slice that can be verified on an Android APK. Identify which decisions depend on live sample evidence.

1. Challenge scoring for absent or vague deadlines, no stop, invalid levels, multiple targets, intrabar ambiguity, stale bars and data gaps. Propose unambiguous default fills, expiry marks and accounting treatment for ambiguity.
2. Check whether imported-history bias, archived snapshots, late edits and report denominators can mislead. Specify the minimum provenance and as-of rules.
3. Cross-check the official Expo template and MWA Memo path, Android release APK and PNG share flow, CoinGecko pool granularity and key placement. Flag blockers and likely schedule slips.
4. Pressure-test the solo schedule. Name the features to cut first while keeping live capture, CoinGecko scoring and an actual wallet signature demonstrable. Identify any unnecessary infrastructure.
5. Give a go/no-go checklist for the first vertical slice and cite official docs where a decision depends on API behavior. Distinguish verified facts from assumptions.

Review status: pending a Claude Code session. The brief is self-contained. No credentials belong in this document.
