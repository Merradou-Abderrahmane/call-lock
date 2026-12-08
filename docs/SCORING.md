# Scoring policy v0.1

Scope is long-only spot. Track directional views, target predictions and trade plans separately. Store raw-source provenance where permitted, observed and published timestamps, and revisions. Resolve Solana assets by mint. Exclude unresolved assets and unsupported level semantics from scored statistics.

The implemented `hourly-close-v1` slice uses hourly USD closing observations for an explicit entry range, one to three targets and an optional stop. It omits intrahour touches. The API ignores partial and zero-volume bars, stops at a missing interval, and requires a current expiry mark. Portfolio accounting and trade-level evaluation are later scope.

## Evaluation

- Forward track starts at observed capture. Verified calls start at confirmed commitment. Backfill starts at the published time visible in the import and gets a separate cohort. Unknown historical revisions lower evidence quality.
- Use an explicit valid deadline. Default to seven days from the evaluation start. Unclear starts or deadlines go to review. Use the same configured cutoff throughout a profile and export.
- Store the pool, denomination and evaluator version. Use the first complete bar after the effective start when evaluating market entries. For range entries, use the first observed qualifying price where trade data is available. Otherwise use a documented conservative candle benchmark. Never assume a level traded through a gap or recover an intrabar sequence from OHLC alone.
- Use only real market evidence. Forward-filled zero-volume bars do not establish a touch. Discard bars overlapping the capture time or report cutoff unless finer observations can establish the relevant sequence within the window. Treat uncovered periods as unknown and distinguish them from proven no-trade intervals.
- Before entry, an expired call is No entry. After entry, track targets in order, stop or expiry. If target and stop ordering can affect the result and trades cannot resolve it, return Ambiguous. Missing market coverage yields Insufficient data.
- Missing stop remains absent. A valid but wide stop remains the stated stop. An invalid long plan such as a stop above entry requires review.
- With several targets, record each target and the remainder outcome. An expired remainder uses the last eligible market benchmark at or before expiry, subject to a freshness rule documented in the implementation.
- Keep open, no entry, expired, ambiguous and insufficient-data outcomes visible. Publish target-hit counts with their denominators. Use no future observations when computing an as-of report.

## Paper portfolio

Chronological event replay with deterministic tie ordering. Fixed notional per trade, cap by both available cash and configured policy. Skip oversubscribed entries explicitly. Split quantity equally across explicit targets. Apply stop or expiry to the remainder. Include configurable costs. Track realized P&L, period-end marked equity, coverage and model assumptions. Preserve resolved legs for ambiguous positions, show the unresolved count and label equity partial if positions cannot be resolved. A report can claim a portfolio result only when it uses the capital constraint.

Acceptance cases cover no entry, no stop, wide/invalid stop, TP1 then stop, expiry after entry, stale/delayed data, one candle with conflicting events, UTC report cutoff, simultaneous cash use, duplicate capture, changed payload and replay stability.
