import { replaySpotPlan, type SpotPlan } from "../packages/scoring/spot-replay.ts";

const HOUR = 3_600_000;
const BASE = "https://pro-api.coingecko.com/api/v3/onchain/networks/solana";
export const addressPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type Market = { mint: string; pool: string; name: string; side: "base" | "quote" };

export function replayHourlyCloses(plan: SpotPlan, rows: unknown[], now: number) {
  const cutoff = Math.min(plan.expiresAt, now);
  const firstOpen = Math.ceil(plan.startsAt / HOUR) * HOUR;
  const lastClose = Math.floor(cutoff / HOUR) * HOUR;
  const closes = new Map<number, number>();
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [seconds, , , , price, volume] = row;
    const open = seconds * 1000;
    if (typeof seconds !== "number" || !Number.isSafeInteger(open) || open % HOUR !== 0 ||
      typeof price !== "number" || !Number.isFinite(price) || price <= 0 ||
      typeof volume !== "number" || !Number.isFinite(volume) || volume <= 0) continue;
    if (open >= firstOpen && open + HOUR <= lastClose) closes.set(open + HOUR, price);
  }
  const observations: { at: number; price: number }[] = [];
  let missingAt: number | undefined;
  for (let at = firstOpen + HOUR; at <= lastClose; at += HOUR) {
    const price = closes.get(at);
    if (price === undefined) {
      missingAt = at;
      break;
    }
    observations.push({ at, price });
  }
  const completedWithoutBars = now >= plan.expiresAt && observations.length === 0;
  const interruption = missingAt ?? (completedWithoutBars ? cutoff : undefined);
  const last = observations.at(-1);
  const evaluation = replaySpotPlan(plan, {
    observations,
    coveredThrough: cutoff,
    expiryBenchmark: last && cutoff - last.at < HOUR ? last : undefined,
    interruption: interruption === undefined ? undefined : { at: interruption, kind: "insufficient_data" },
  }, now);
  return { ...evaluation, series: observations, model: "hourly-close-v1", asOf: now };
}

export function createMarketProvider(apiKey: string, request: typeof fetch = fetch) {
  async function get<T>(path: string): Promise<T> {
    if (!apiKey) throw new Error("CoinGecko access is not configured on the server.");
    const response = await request(BASE + path, {
      headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("CoinGecko market data is temporarily unavailable.");
    return response.json() as Promise<T>;
  }
  return {
    async resolve(mint: string): Promise<Market | null> {
      const response = await get<{ data: {
        attributes: { address: string; name: string };
        relationships: { base_token: { data: { id: string } }; quote_token: { data: { id: string } } };
      }[] }>(`/tokens/${mint}/pools`);
      const tokenId = `solana_${mint}`;
      for (const candidate of response.data) {
        const side = candidate.relationships.base_token.data.id === tokenId ? "base"
          : candidate.relationships.quote_token.data.id === tokenId ? "quote" : null;
        if (side && addressPattern.test(candidate.attributes.address)) {
          return { mint, pool: candidate.attributes.address, side, name: candidate.attributes.name };
        }
      }
      return null;
    },
    async candles(market: Market, end: number): Promise<unknown[]> {
      const query = new URLSearchParams({
        currency: "usd", token: market.side, aggregate: "1", limit: "200",
        include_empty_intervals: "false", before_timestamp: String(Math.floor(end / 1000)),
      });
      const response = await get<{ data: { attributes: { ohlcv_list: unknown[] } } }>(
        `/pools/${market.pool}/ohlcv/hour?${query}`,
      );
      return response.data.attributes.ohlcv_list;
    },
  };
}
