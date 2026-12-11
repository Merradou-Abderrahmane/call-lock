import { replaySpotPlan, type SpotPlan } from "../packages/scoring/spot-replay.ts";

const HOUR = 3_600_000;
const BASE = "https://pro-api.coingecko.com/api/v3/onchain/networks/solana";
const SOL_ID = "solana_So11111111111111111111111111111111111111112";
const USD_REFERENCE_IDS = new Set([
  "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "solana_Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);
export const addressPattern = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type Market = { mint: string; pool: string; name: string; side: "base" | "quote"; image?: string | null };
/** A coin CoinGecko lists by id, used for calls that name a ticker instead of a Solana mint. */
export type Coin = { kind: "coin"; id: string; symbol: string; name: string; image?: string | null };

const API = "https://pro-api.coingecko.com/api/v3";

/**
 * Turns CoinGecko price points into hourly rows shaped like OHLCV ([open seconds, o, h, l, close, volume]).
 * Each row's close is the last price point inside that hour, so the scorer reads it at the hour's end.
 */
export function coinChartToRows(chart: { prices?: unknown; total_volumes?: unknown }): unknown[] {
  const volumes = new Map<number, number>();
  for (const point of Array.isArray(chart.total_volumes) ? chart.total_volumes : []) {
    if (Array.isArray(point) && typeof point[0] === "number" && typeof point[1] === "number") {
      volumes.set(Math.floor(point[0] / HOUR) * HOUR, point[1]);
    }
  }
  const last = new Map<number, { at: number; price: number }>();
  for (const point of Array.isArray(chart.prices) ? chart.prices : []) {
    if (!Array.isArray(point)) continue;
    const [at, price] = point;
    if (typeof at !== "number" || typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;
    const open = Math.floor(at / HOUR) * HOUR;
    const seen = last.get(open);
    if (!seen || at >= seen.at) last.set(open, { at, price });
  }
  return [...last.entries()].sort((a, b) => a[0] - b[0]).map(([open, { price }]) => {
    const volume = volumes.get(open);
    return [open / 1000, price, price, price, price, volume && volume > 0 ? volume : 1];
  });
}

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

/** Keeps a logo address only when it is a plain https image link. */
export function imageUrl(value: unknown): string | null {
  return typeof value === "string" && /^https:\/\/[^\s"'<>]+$/.test(value) && !value.includes("missing") ? value : null;
}

export function createMarketProvider(apiKey: string, request: typeof fetch = fetch) {
  async function get<T>(path: string, base = BASE): Promise<T> {
    if (!apiKey) throw new Error("CoinGecko access is not configured on the server.");
    const response = await request(base + path, {
      headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("CoinGecko market data is temporarily unavailable.");
    return response.json() as Promise<T>;
  }
  return {
    async resolve(mint: string): Promise<Market | null> {
      const response = await get<{ data: {
        attributes: { address: string; name: string; reserve_in_usd?: string };
        relationships?: { base_token?: { data?: { id: string } }; quote_token?: { data?: { id: string } } };
      }[]; included?: { id: string; attributes?: { image_url?: string | null } }[] }>(
        `/tokens/${mint}/pools?include=base_token%2Cquote_token`);
      const tokenId = `solana_${mint}`;
      const image = imageUrl(response.included?.find(token => token.id === tokenId)?.attributes?.image_url);
      let best: { market: Market; priority: number; reserve: number } | null = null;
      for (const candidate of response.data) {
        const base = candidate.relationships?.base_token?.data?.id;
        const quote = candidate.relationships?.quote_token?.data?.id;
        const { address: pool, name, reserve_in_usd } = candidate.attributes;
        if (!base || !quote || base === quote || !addressPattern.test(pool)) continue;
        const side = base === tokenId ? "base" : quote === tokenId ? "quote" : null;
        if (!side) continue;
        const counterAsset = side === "base" ? quote : base;
        const priority = USD_REFERENCE_IDS.has(counterAsset) ? 2 : counterAsset === SOL_ID ? 1 : 0;
        const usd = Number(reserve_in_usd);
        const reserve = Number.isFinite(usd) && usd > 0 ? usd : 0;
        if (!best || priority > best.priority || (priority === best.priority && reserve > best.reserve)) {
          best = { market: { mint, pool, side, name, image }, priority, reserve };
        }
      }
      return best?.market ?? null;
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
    /** Finds the coin with this exact symbol; when several share it, the one with the best market cap rank. */
    async resolveTicker(symbol: string): Promise<Coin | null> {
      const response = await get<{ coins?: { id: string; symbol: string; name: string; market_cap_rank: number | null;
        large?: string; thumb?: string }[] }>(
        `/search?query=${encodeURIComponent(symbol)}`, API);
      const matches = (response.coins ?? []).filter(coin => coin.symbol?.toLowerCase() === symbol.toLowerCase());
      const ranked = matches.filter(coin => typeof coin.market_cap_rank === "number")
        .sort((a, b) => a.market_cap_rank! - b.market_cap_rank!);
      const coin = ranked[0] ?? null;
      return coin ? { kind: "coin", id: coin.id, symbol: coin.symbol.toUpperCase(), name: coin.name,
        image: imageUrl(coin.large ?? coin.thumb) } : null;
    },
    /** Hourly price rows for a coin over the 760 hours before `end`, enough for a 30-day window (CoinGecko returns hourly points for ranges up to 90 days). */
    async coinCandles(coin: Coin, end: number): Promise<unknown[]> {
      const to = Math.floor(end / 1000);
      const query = new URLSearchParams({ vs_currency: "usd", from: String(to - 760 * 3600), to: String(to) });
      const chart = await get<{ prices?: unknown; total_volumes?: unknown }>(
        `/coins/${encodeURIComponent(coin.id)}/market_chart/range?${query}`, API);
      return coinChartToRows(chart);
    },
  };
}
