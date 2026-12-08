export type SpotPlan = {
  startsAt: number;
  expiresAt: number;
  entry: { kind: "market" } | { kind: "range"; low: number; high: number };
  targets: readonly number[];
  stop?: number;
};

export type PriceObservation = { at: number; price: number };
type Event = { kind: "entry" | "target" | "stop" | "expiry"; at: number; price: number };
export type ReplayStatus =
  | "open"
  | "no_entry"
  | "stopped"
  | "targets_complete"
  | "expired"
  | "ambiguous"
  | "insufficient_data"
  | "needs_review";

export type MarketEvidence = {
  observations: readonly PriceObservation[];
  coveredThrough: number;
  // First unknown instant, such as an unresolved OHLC bar or uncovered gap.
  interruption?: { at: number; kind: "ambiguous" | "insufficient_data" };
  // Supply the expiry benchmark only when the adapter confirms its coverage and freshness.
  expiryBenchmark?: PriceObservation;
};

const positivePrice = (value: number) => Number.isFinite(value) && value > 0;

function isValidPlan(plan: SpotPlan): boolean {
  const { startsAt, expiresAt, entry, targets, stop } = plan;
  if (!Number.isSafeInteger(startsAt) || !Number.isSafeInteger(expiresAt) || startsAt >= expiresAt) {
    return false;
  }
  if (targets.length === 0 || targets.some((target, index) =>
    !positivePrice(target) || (index > 0 && target <= targets[index - 1]))) {
    return false;
  }
  if (stop !== undefined && (!positivePrice(stop) || stop >= targets[0])) return false;
  if (entry.kind === "market") return true;
  return positivePrice(entry.low) && positivePrice(entry.high) &&
    entry.low <= entry.high && entry.high < targets[0] &&
    (stop === undefined || stop < entry.low);
}

export function replaySpotPlan(
  plan: SpotPlan,
  market: MarketEvidence,
  asOf: number,
): { status: ReplayStatus; events: Event[] } {
  const events: Event[] = [];
  const result = (status: ReplayStatus) => ({ status, events });
  if (!isValidPlan(plan)) return result("needs_review");
  if (!Number.isSafeInteger(asOf) || !Number.isSafeInteger(market.coveredThrough)) {
    throw new RangeError("Invalid as-of time or coverage end");
  }

  const cutoff = Math.min(plan.expiresAt, asOf);
  if (cutoff <= plan.startsAt) return result("open");
  const observedThrough = Math.min(cutoff, market.coveredThrough);
  const interruption = market.interruption;
  let entered = false;
  let targetsReached = 0;
  let previousAt = -Infinity;

  // The adapter supplies observations in actual trade order, including same-time trades.
  for (const { at, price } of market.observations) {
    if (!Number.isSafeInteger(at) || at < previousAt || !positivePrice(price)) {
      throw new RangeError("Expected ordered, positive market observations");
    }
    previousAt = at;
    if (at <= plan.startsAt) continue;
    if (at > observedThrough || (interruption && at >= interruption.at)) break;

    if (!entered) {
      const { entry } = plan;
      if (entry.kind === "range" && (price < entry.low || price > entry.high)) continue;
      if (price >= plan.targets[0] || (plan.stop !== undefined && price <= plan.stop)) {
        return result("needs_review");
      }
      events.push({ kind: "entry", at, price });
      entered = true;
      continue;
    }

    if (plan.stop !== undefined && price <= plan.stop) {
      events.push({ kind: "stop", at, price });
      return result("stopped");
    }
    while (targetsReached < plan.targets.length && price >= plan.targets[targetsReached]) {
      events.push({ kind: "target", at, price });
      targetsReached++;
    }
    if (targetsReached === plan.targets.length) return result("targets_complete");
  }

  if (interruption && interruption.at <= cutoff) return result(interruption.kind);
  if (observedThrough < cutoff) return result("insufficient_data");
  if (asOf < plan.expiresAt) return result("open");
  if (!entered) return result("no_entry");
  const mark = market.expiryBenchmark;
  if (!mark || !positivePrice(mark.price) || !Number.isSafeInteger(mark.at) ||
    mark.at < events[events.length - 1].at || mark.at > cutoff) {
    return result("insufficient_data");
  }
  events.push({ kind: "expiry", at: plan.expiresAt, price: mark.price });
  return result("expired");
}
