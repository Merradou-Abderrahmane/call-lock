import { strict as assert } from "node:assert";
import { test } from "node:test";
import { replaySpotPlan, type SpotPlan } from "./spot-replay.ts";

const plan: SpotPlan = {
  startsAt: 0,
  expiresAt: 10,
  entry: { kind: "range", low: 145, high: 148 },
  targets: [155, 162],
  stop: 139,
};

test("tracks partial target before stop", () => {
  const result = replaySpotPlan(plan, { coveredThrough: 10, observations: [
    { at: 1, price: 147 }, { at: 3, price: 155 }, { at: 5, price: 138 },
  ] }, 10);
  assert.equal(result.status, "stopped");
  assert.deepEqual(result.events.map(({ kind }) => kind), ["entry", "target", "stop"]);
});

test("an expired entry range needs an observed price inside the range", () => {
  const result = replaySpotPlan(plan, { coveredThrough: 10, observations: [
    { at: 1, price: 150 }, { at: 2, price: 144 },
  ] }, 10);
  assert.deepEqual(result, { status: "no_entry", events: [] });
});

test("a stop-free call can expire after entry", () => {
  const market = { coveredThrough: 10, observations: [{ at: 1, price: 147 }], expiryBenchmark: { at: 9, price: 145 } };
  const result = replaySpotPlan({ ...plan, stop: undefined }, market, 10);
  assert.equal(result.status, "expired");
  assert.deepEqual(result.events.at(-1), { kind: "expiry", at: 10, price: 145 });
});

test("does not use a future capture or future market observations", () => {
  const result = replaySpotPlan(plan, { coveredThrough: 10, observations: [
    { at: 0, price: 147 }, { at: 6, price: 147 }, { at: 7, price: 163 },
  ] }, 5);
  assert.deepEqual(result, { status: "open", events: [] });
});

test("stops at unresolved evidence instead of using later trades", () => {
  const result = replaySpotPlan(plan, {
    coveredThrough: 5,
    observations: [{ at: 1, price: 147 }, { at: 9, price: 164 }],
    interruption: { at: 6, kind: "ambiguous" },
  }, 10);
  assert.equal(result.status, "ambiguous");
  assert.equal(result.events.length, 1);
});

test("rejects an invalid stop and needs a fresh benchmark for expiry", () => {
  const market = { coveredThrough: 10, observations: [{ at: 1, price: 147 }] };
  assert.equal(replaySpotPlan({ ...plan, stop: 146 }, market, 10).status, "needs_review");
  assert.equal(replaySpotPlan(plan, market, 10).status, "insufficient_data");
});

test("missing coverage cannot be counted as an expired call with no entry", () => {
  const result = replaySpotPlan(plan, { coveredThrough: 5, observations: [] }, 10);
  assert.equal(result.status, "insufficient_data");
});
