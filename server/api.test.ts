import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { createCallServer } from "./index.ts";
import { createMarketProvider, replayHourlyCloses, type Market } from "./market.ts";
import { MEMO_PROGRAM, MEMO_PROGRAM_V4, verifyPublication, type Challenge, type DevnetTransaction } from "./calls.ts";

const hour = 3_600_000;
const market: Market = {
  mint: "So11111111111111111111111111111111111111112",
  pool: "11111111111111111111111111111111",
  name: "Test pool",
  side: "base",
};
const wallet = "A".repeat(32);
const signature = "B".repeat(88);
const terms = { mint: market.mint, wallet, entryLow: 95, entryHigh: 99,
  targets: [105, 115], stop: 90, hours: 24 };

test("only publishes an exact signature, signer and memo, then handles confirmation retries", async (t) => {
  let record: DevnetTransaction | null = null;
  const server = createCallServer({
    market: { resolve: async () => market, candles: async () => [] },
    transaction: async () => record,
  });
  t.after(() => new Promise<void>((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await post("/v1/challenges", { ...terms, targets: [93] })).status, 400);
  const prepared = await post("/v1/challenges", terms);
  assert.equal(prepared.status, 201);
  const challenge = await prepared.json() as Challenge;
  const path = `/v1/calls/${challenge.id}`;
  assert.equal((await fetch(base + path)).status, 404);
  assert.equal((await post(path + "/confirm", { signature })).status, 202);
  record = {
    blockTime: Math.floor(challenge.createdAt / 1000), meta: { err: null },
    transaction: { signatures: [signature], message: {
      accountKeys: [{ pubkey: wallet, signer: false }],
      instructions: [{ programId: MEMO_PROGRAM, parsed: challenge.memo }],
    } },
  };
  assert.equal((await post(path + "/confirm", { signature })).status, 422);
  record.transaction.message.accountKeys[0].signer = true;
  record.transaction.message.instructions[0].parsed = "wrong memo";
  assert.equal((await post(path + "/confirm", { signature })).status, 422);
  record.transaction.message.instructions[0].parsed = challenge.memo;
  const confirmed = await post(path + "/confirm", { signature });
  assert.equal(confirmed.status, 200);
  assert.equal((await confirmed.json()).signature, signature);
  assert.equal((await post(path + "/confirm", { signature })).status, 200);
  assert.equal((await post(path + "/confirm", { signature: "C".repeat(88) })).status, 409);
  assert.equal((await fetch(base + path)).status, 200);
  assert.equal((await fetch(base + path + "/replay")).status, 200);
});

test("the close-only adapter ignores incomplete and pre-lock candles", () => {
  const plan = { startsAt: hour / 2, expiresAt: 8 * hour,
    entry: { kind: "range" as const, low: 95, high: 99 }, targets: [105, 115], stop: 90 };
  const bar = (n: number, price: number, volume = 1) => [n * 3600, price, price, price, price, volume];
  const rows = [bar(0, 98), bar(1, 97), bar(2, 106), bar(3, 116)];
  const result = replayHourlyCloses(plan, rows, 3.5 * hour);
  assert.equal(result.status, "open");
  assert.deepEqual(result.events.map(event => [event.kind, event.at]), [["entry", 2 * hour], ["target", 3 * hour]]);
  const gap = replayHourlyCloses(plan, [bar(1, 97), bar(2, 97, 0), bar(3, 116)], 5 * hour);
  assert.equal(gap.status, "insufficient_data");
  assert.equal(gap.events.length, 1);
});

test("the provider fixes the USD orientation to the selected mint and keeps its key server-side", async () => {
  const requests: URL[] = [];
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    requests.push(url);
    assert.equal(new Headers(init?.headers).get("x-cg-pro-api-key"), "fixture-only");
    assert.equal(url.hostname, "pro-api.coingecko.com");
    if (url.pathname.includes("/tokens/")) return Response.json({ data: [{
      attributes: { address: market.pool, name: market.name },
      relationships: {
        base_token: { data: { id: "solana_another-token" } },
        quote_token: { data: { id: `solana_${market.mint}` } },
      },
    }] });
    return Response.json({ data: { attributes: { ohlcv_list: [[0, 1, 1, 1, 1, 1]] } } });
  };
  const provider = createMarketProvider("fixture-only", request);
  const resolved = await provider.resolve(market.mint);
  assert.equal(resolved?.side, "quote");
  assert.ok(resolved);
  assert.deepEqual(await provider.candles(resolved, 3 * hour), [[0, 1, 1, 1, 1, 1]]);
  assert.equal(requests[1].searchParams.get("token"), "quote");
  assert.equal(requests[1].searchParams.get("currency"), "usd");
  assert.equal(requests[1].searchParams.get("include_empty_intervals"), "false");
});

test("SOL uses the highest-reserve established USD pair instead of an unrelated token pool", async () => {
  const sol = `solana_${market.mint}`;
  const usdc = "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const candidate = (address: string, base: string, quote: string, reserve: string) => ({
    attributes: { address, name: address, reserve_in_usd: reserve },
    relationships: { base_token: { data: { id: base } }, quote_token: { data: { id: quote } } },
  });
  const shallow = "B".repeat(32);
  const deeper = "C".repeat(32);
  const request: typeof fetch = async () => Response.json({ data: [
    candidate(market.pool, "solana_unrelated", sol, "9000000"),
    candidate(shallow, sol, usdc, "20000"),
    candidate(deeper, usdc, sol, "2000000"),
  ] });
  const resolved = await createMarketProvider("fixture-only", request).resolve(market.mint);
  assert.equal(resolved?.pool, deeper);
  assert.equal(resolved?.side, "quote");
});

test("labels the memo with the configured cluster and keeps devnet as the default", async () => {
  const { createChallenge } = await import("./calls.ts");
  const { wallet: owner, ...levels } = terms;
  assert.match(createChallenge(levels, owner, market, Date.now()).memo, /^Call Lock v1 \| devnet \| /);
  assert.match(createChallenge(levels, owner, market, Date.now(), "localnet").memo, /^Call Lock v1 \| localnet \| /);
});

test("only runs a localnet server against a loopback RPC", () => {
  const stub = { resolve: async () => market, candles: async () => [] };
  for (const rpcUrl of [undefined, "https://api.devnet.solana.com", "http://10.0.2.2:8899", "http://user:pw@127.0.0.1:8899"]) {
    assert.throws(() => createCallServer({ cluster: "localnet", rpcUrl, market: stub }), /loopback RPC/);
  }
  createCallServer({ cluster: "localnet", rpcUrl: "http://127.0.0.1:8899", market: stub }).close();
});

test("accepts the v3 and v4 Memo programs and rejects any other program", async () => {
  const { createChallenge } = await import("./calls.ts");
  const { wallet, ...levels } = terms;
  const signature = "B".repeat(88);
  const challenge = createChallenge(levels, wallet, market, Date.now());
  const record = (programId: string): DevnetTransaction => ({
    blockTime: Math.floor(challenge.createdAt / 1000), meta: { err: null },
    transaction: { signatures: [signature], message: {
      accountKeys: [{ pubkey: wallet, signer: true }],
      instructions: [{ programId, parsed: challenge.memo }],
    } },
  });
  assert.ok(verifyPublication(challenge, signature, record(MEMO_PROGRAM)));
  assert.ok(verifyPublication(challenge, signature, record(MEMO_PROGRAM_V4)));
  assert.equal(verifyPublication(challenge, signature, record("Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo")), null);
  assert.equal(verifyPublication(challenge, signature, record("11111111111111111111111111111111")), null);
});
