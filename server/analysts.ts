import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { addressPattern, replayHourlyCloses, type Market } from "./market.ts";

const HOUR = 3_600_000;
export const WINDOW_HOURS = 168;
const MAX_TEXT = 2000;
const X_EPOCH = 1288834974657n;

export type Platform = "telegram" | "x";
export type Post = { url: string; postedAt: number; text: string };
export type ParsedCall = {
  mint: string | null;
  entryLow: number | null;
  entryHigh: number | null;
  targets: number[];
  stop: number | null;
};
export type CallScore = {
  callPrice: number;
  calledAt: number;
  peak: number;
  peakMultiple: number;
  hoursToPeak: number;
  low: number;
  drawdownPct: number;
  last: number;
  returnPct: number;
  windowEndsAt: number;
  complete: boolean;
  plan?: { status: string; events: { kind: string; at: number; price: number }[] };
  series: { at: number; price: number }[];
};
export type MarketSource = {
  resolve(mint: string): Promise<Market | null>;
  candles(market: Market, end: number): Promise<unknown[]>;
};

// ---------- Parsing ----------

const HANDLE = { telegram: /^[A-Za-z][A-Za-z0-9_]{3,31}$/, x: /^[A-Za-z0-9_]{1,15}$/ };

export function parseHandle(platform: unknown, input: unknown): { platform: Platform; handle: string } | null {
  if ((platform !== "telegram" && platform !== "x") || typeof input !== "string") return null;
  let value = input.trim();
  const link = value.match(/^(?:https?:\/\/)?(?:www\.)?(?:t\.me\/(?:s\/)?|x\.com\/|twitter\.com\/)([^/?#\s]+)/i);
  if (link) value = link[1];
  value = value.replace(/^@/, "");
  return HANDLE[platform].test(value) ? { platform, handle: value } : null;
}

export function profileUrl(platform: Platform, handle: string) {
  return platform === "telegram" ? `https://t.me/s/${handle}` : `https://x.com/${handle}`;
}

/** Posting time encoded in an X status ID (snowflake), so pasted X calls keep their real time. */
export function xStatus(url: unknown): { handle: string; id: string; postedAt: number } | null {
  if (typeof url !== "string") return null;
  const match = url.trim().match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{6,20})/i);
  if (!match) return null;
  const postedAt = Number((BigInt(match[2]) >> 22n) + X_EPOCH);
  if (!Number.isSafeInteger(postedAt) || postedAt < Date.UTC(2010, 10, 4)) return null;
  return { handle: match[1], id: match[2], postedAt };
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
function decode(text: string) {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => entities[name]);
}

/** Reads posts from Telegram's public channel preview (t.me/s/<channel>). */
export function parseTelegramPage(html: string, channel: string): { posts: Post[]; before: number | null } {
  const posts: Post[] = [];
  const blocks = html.split(/<div class="tgme_widget_message_wrap/).slice(1);
  for (const block of blocks) {
    const post = block.match(/data-post="([A-Za-z0-9_]+)\/(\d+)"/);
    const time = block.match(/<time[^>]*datetime="([^"]+)"/);
    if (!post || !time || post[1].toLowerCase() !== channel.toLowerCase()) continue;
    const postedAt = Date.parse(time[1]);
    const body = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!Number.isFinite(postedAt) || !body) continue;
    const links = [...body[1].matchAll(/href="([^"]+)"/g)].map(match => decode(match[1]));
    const text = decode(body[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim();
    posts.push({
      url: `https://t.me/${post[1]}/${post[2]}`,
      postedAt,
      text: [text, ...links].join("\n").slice(0, MAX_TEXT),
    });
  }
  const before = html.match(/class="tme_messages_more[^"]*"[^>]*data-before="(\d+)"/) ??
    html.match(/data-before="(\d+)"[^>]*class="tme_messages_more/);
  return { posts, before: before ? Number(before[1]) : null };
}

// Common program and token-list addresses that show up in posts but are not calls.
const IGNORED = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
]);

export function parseCallText(text: string): ParsedCall {
  const candidates = text.match(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g) ?? [];
  const mint = candidates.find(value => addressPattern.test(value) && !IGNORED.has(value) &&
    /[0-9]/.test(value) && /[a-z]/.test(value) && /[A-Z]/.test(value)) ?? null;
  const number = "\\$?([0-9]+(?:\\.[0-9]+)?(?:e[+-]?[0-9]+)?)";
  const entry = text.match(new RegExp(`\\b(?:entry|buy(?: zone)?)\\s*[:=@]?\\s*${number}(?:\\s*[-–]\\s*${number})?`, "i"));
  const targets = [...text.matchAll(new RegExp(`\\b(?:TP|target)\\s*[1-5]?\\s*[:=]?\\s*${number}`, "gi"))]
    .map(match => Number(match[1])).filter(value => value > 0).slice(0, 3);
  const stop = text.match(new RegExp(`\\b(?:SL|stop(?:\\s*loss)?)\\s*[:=]?\\s*${number}`, "i"));
  const low = entry ? Number(entry[1]) : null;
  const high = entry ? Number(entry[2] ?? entry[1]) : null;
  return {
    mint,
    entryLow: low && high ? Math.min(low, high) : null,
    entryHigh: low && high ? Math.max(low, high) : null,
    targets,
    stop: stop ? Number(stop[1]) : null,
  };
}

// ---------- Scoring ----------

/**
 * Scores a call on hourly closes: the reference price is the first hourly close after the post,
 * then the peak, the lowest close and the last close inside the window.
 */
export function scoreCall(call: { postedAt: number } & ParsedCall, rows: unknown[], now: number,
  windowHours = WINDOW_HOURS): CallScore | null {
  const closes: { at: number; price: number }[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [seconds, , , , price, volume] = row;
    if (typeof seconds !== "number" || typeof price !== "number" || !(price > 0) ||
      typeof volume !== "number" || !(volume > 0)) continue;
    const at = seconds * 1000 + HOUR;
    if (at % HOUR === 0 && at > call.postedAt && at <= Math.min(now, call.postedAt + windowHours * HOUR)) {
      closes.push({ at, price });
    }
  }
  closes.sort((a, b) => a.at - b.at);
  const first = closes[0];
  if (!first || first.at - call.postedAt > 2 * HOUR) return null;
  let peak = first;
  let low = first;
  for (const point of closes) {
    if (point.price > peak.price) peak = point;
    if (point.price < low.price) low = point;
  }
  const last = closes.at(-1)!;
  const windowEndsAt = call.postedAt + windowHours * HOUR;
  const score: CallScore = {
    callPrice: first.price,
    calledAt: first.at,
    peak: peak.price,
    peakMultiple: round(peak.price / first.price, 3),
    hoursToPeak: Math.round((peak.at - first.at) / HOUR),
    low: low.price,
    drawdownPct: round((low.price / first.price - 1) * 100, 1),
    last: last.price,
    returnPct: round((last.price / first.price - 1) * 100, 1),
    windowEndsAt,
    complete: now >= windowEndsAt + HOUR,
    series: closes,
  };
  if (call.targets.length) {
    const replay = replayHourlyCloses({
      startsAt: call.postedAt,
      expiresAt: windowEndsAt,
      entry: call.entryLow && call.entryHigh
        ? { kind: "range", low: call.entryLow, high: call.entryHigh } : { kind: "market" },
      targets: call.targets,
      stop: call.stop ?? undefined,
    }, rows, now);
    score.plan = { status: replay.status, events: replay.events };
  }
  return score;
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;

export function summarize(scores: CallScore[]) {
  const sorted = scores.map(score => score.peakMultiple).sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  const median = sorted.length === 0 ? null
    : sorted.length % 2 ? sorted[middle] : round((sorted[middle - 1] + sorted[middle]) / 2, 3);
  const closed = scores.filter(score => score.complete);
  return {
    scored: scores.length,
    medianPeakMultiple: median,
    hit2xRate: scores.length ? round(scores.filter(score => score.peakMultiple >= 2).length / scores.length, 3) : null,
    winRate: closed.length ? round(closed.filter(score => score.returnPct > 0).length / closed.length, 3) : null,
    avgReturnPct: closed.length ? round(closed.reduce((sum, score) => sum + score.returnPct, 0) / closed.length, 1) : null,
  };
}

// ---------- Storage and routes ----------

type CallRow = {
  id: string; analyst_id: string; source_url: string; posted_at: number; text: string;
  mint: string | null; parsed: string; market: string | null; status: string; score: string | null;
};
type AnalystRow = {
  id: string; platform: Platform; handle: string; added_at: number; imported_at: number | null;
};

export function createAnalystStore(db: DatabaseSync, market: MarketSource, options: {
  fetchPage?: (url: string) => Promise<string>;
  now?: () => number;
} = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS analysts (
      id TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      handle TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      imported_at INTEGER,
      UNIQUE (platform, handle COLLATE NOCASE)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS analyst_calls (
      id TEXT PRIMARY KEY,
      analyst_id TEXT NOT NULL REFERENCES analysts(id),
      source_url TEXT NOT NULL UNIQUE,
      posted_at INTEGER NOT NULL,
      text TEXT NOT NULL,
      mint TEXT,
      parsed TEXT NOT NULL,
      market TEXT,
      status TEXT NOT NULL,
      score TEXT
    ) STRICT;
    CREATE INDEX IF NOT EXISTS analyst_calls_by_analyst ON analyst_calls (analyst_id, posted_at DESC);
    CREATE TABLE IF NOT EXISTS market_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  `);
  const now = options.now ?? Date.now;
  const fetchPage = options.fetchPage ?? (async (url: string) => {
    const response = await fetch(url, {
      headers: { "user-agent": "CallLock/0.1 (+https://calllock.merradou.com)", accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Telegram answered ${response.status}.`);
    return response.text();
  });

  const sql = {
    insertAnalyst: db.prepare("INSERT INTO analysts (id, platform, handle, added_at) VALUES (?, ?, ?, ?)"),
    findAnalyst: db.prepare("SELECT * FROM analysts WHERE platform = ? AND handle = ? COLLATE NOCASE"),
    getAnalyst: db.prepare("SELECT * FROM analysts WHERE id = ?"),
    listAnalysts: db.prepare("SELECT * FROM analysts ORDER BY added_at DESC LIMIT 200"),
    imported: db.prepare("UPDATE analysts SET imported_at = ? WHERE id = ?"),
    insertCall: db.prepare(`INSERT OR IGNORE INTO analyst_calls
      (id, analyst_id, source_url, posted_at, text, mint, parsed, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    calls: db.prepare("SELECT * FROM analyst_calls WHERE analyst_id = ? ORDER BY posted_at DESC LIMIT 200"),
    toScore: db.prepare(`SELECT * FROM analyst_calls WHERE analyst_id = ? AND status IN ('pending', 'open')
      ORDER BY posted_at DESC LIMIT ?`),
    setScore: db.prepare("UPDATE analyst_calls SET market = ?, status = ?, score = ? WHERE id = ?"),
    cacheGet: db.prepare("SELECT value FROM market_cache WHERE key = ?"),
    cacheSet: db.prepare("INSERT OR REPLACE INTO market_cache (key, value) VALUES (?, ?)"),
  };

  async function cached<T>(key: string, keep: boolean, load: () => Promise<T>): Promise<T> {
    const hit = sql.cacheGet.get(key) as { value: string } | undefined;
    if (hit) return JSON.parse(hit.value);
    const value = await load();
    if (keep) sql.cacheSet.run(key, JSON.stringify(value));
    return value;
  }

  function addCall(analystId: string, post: Post) {
    const parsed = parseCallText(post.text);
    if (!parsed.mint) return false;
    const result = sql.insertCall.run(randomUUID(), analystId, post.url, post.postedAt,
      post.text.slice(0, MAX_TEXT), parsed.mint, JSON.stringify(parsed), "pending");
    return result.changes > 0;
  }

  async function importTelegram(analyst: AnalystRow, pages = 3) {
    let before: number | null = null;
    let found = 0;
    let added = 0;
    for (let page = 0; page < pages; page++) {
      const url = profileUrl("telegram", analyst.handle) + (before ? `?before=${before}` : "");
      const result = parseTelegramPage(await fetchPage(url), analyst.handle);
      for (const post of result.posts) {
        if (parseCallText(post.text).mint) found++;
        if (addCall(analyst.id, post)) added++;
      }
      if (!result.before || result.before === before) break;
      before = result.before;
    }
    sql.imported.run(now(), analyst.id);
    return { found, added };
  }

  async function scorePending(analystId: string, limit = 12) {
    const rows = sql.toScore.all(analystId, limit) as CallRow[];
    let index = 0;
    async function worker() {
      while (index < rows.length) {
        const row = rows[index++];
        const parsed: ParsedCall = JSON.parse(row.parsed);
        try {
          const found = row.market ? JSON.parse(row.market) as Market
            : await cached(`pool:${row.mint}`, true, () => market.resolve(row.mint!));
          if (!found) {
            sql.setScore.run(null, "unresolved", null, row.id);
            continue;
          }
          const at = now();
          const end = Math.min(at, row.posted_at + (WINDOW_HOURS + 1) * HOUR);
          const done = at >= row.posted_at + (WINDOW_HOURS + 1) * HOUR;
          const candles = await cached(`ohlcv:${found.pool}:${found.side}:${Math.floor(end / HOUR)}`, done,
            () => market.candles(found, end));
          const score = scoreCall({ postedAt: row.posted_at, ...parsed }, candles, at);
          const status = !score ? (done ? "no_data" : "pending") : score.complete ? "closed" : "open";
          sql.setScore.run(JSON.stringify(found), status, score ? JSON.stringify(score) : null, row.id);
        } catch {
          // Leave the call pending; the next profile view retries it.
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
  }

  function view(analyst: AnalystRow, withCalls: boolean) {
    const rows = sql.calls.all(analyst.id) as CallRow[];
    const scores = rows.flatMap(row => row.score ? [JSON.parse(row.score) as CallScore] : []);
    const best = rows.filter(row => row.score)
      .map(row => ({ row, score: JSON.parse(row.score!) as CallScore }))
      .sort((a, b) => b.score.peakMultiple - a.score.peakMultiple)[0];
    const name = (row: CallRow) => row.market ? (JSON.parse(row.market) as Market).name : null;
    return {
      id: analyst.id,
      platform: analyst.platform,
      handle: analyst.handle,
      url: profileUrl(analyst.platform, analyst.handle),
      addedAt: analyst.added_at,
      importedAt: analyst.imported_at,
      stats: {
        calls: rows.length,
        pending: rows.filter(row => row.status === "pending").length,
        open: rows.filter(row => row.status === "open").length,
        ...summarize(scores),
        best: best ? { pool: name(best.row), peakMultiple: best.score.peakMultiple, sourceUrl: best.row.source_url } : null,
      },
      calls: withCalls ? rows.map(row => {
        const score = row.score ? JSON.parse(row.score) as CallScore : null;
        return {
          id: row.id,
          sourceUrl: row.source_url,
          postedAt: row.posted_at,
          text: row.text.slice(0, 400),
          mint: row.mint,
          call: JSON.parse(row.parsed) as ParsedCall,
          pool: name(row),
          status: row.status,
          score,
        };
      }) : undefined,
      windowHours: WINDOW_HOURS,
      model: "hourly-close-v1",
      attribution: "Data by CoinGecko API",
    };
  }

  return {
    async add(body: unknown) {
      const input = body as { platform?: unknown; handle?: unknown } | null;
      const parsed = parseHandle(input?.platform, input?.handle);
      if (!parsed) return { status: 400, data: { error: "Enter a public Telegram channel or an X handle." } };
      let analyst = sql.findAnalyst.get(parsed.platform, parsed.handle) as AnalystRow | undefined;
      if (!analyst) {
        sql.insertAnalyst.run(randomUUID(), parsed.platform, parsed.handle, now());
        analyst = sql.findAnalyst.get(parsed.platform, parsed.handle) as AnalystRow;
      }
      let imported: { found: number; added: number } | null = null;
      if (analyst.platform === "telegram") {
        try {
          imported = await importTelegram(analyst);
        } catch {
          return { status: 502, data: { error: "Telegram did not return this channel's public posts.", analyst: view(analyst, false) } };
        }
        await scorePending(analyst.id);
      }
      return { status: 201, data: { ...view(sql.getAnalyst.get(analyst.id) as AnalystRow, true), imported } };
    },
    list() {
      return { status: 200, data: { analysts: (sql.listAnalysts.all() as AnalystRow[]).map(row => view(row, false)),
        attribution: "Data by CoinGecko API" } };
    },
    async get(id: string) {
      const analyst = sql.getAnalyst.get(id) as AnalystRow | undefined;
      if (!analyst) return { status: 404, data: { error: "Analyst not found." } };
      await scorePending(id);
      return { status: 200, data: view(analyst, true) };
    },
    async refresh(id: string) {
      const analyst = sql.getAnalyst.get(id) as AnalystRow | undefined;
      if (!analyst) return { status: 404, data: { error: "Analyst not found." } };
      if (analyst.platform !== "telegram") return { status: 409, data: { error: "X calls are added by sharing or pasting a post." } };
      if (analyst.imported_at && now() - analyst.imported_at < 5 * 60_000) {
        return { status: 200, data: view(analyst, true) };
      }
      try {
        await importTelegram(analyst, 1);
      } catch {
        return { status: 502, data: { error: "Telegram did not return this channel's public posts." } };
      }
      await scorePending(id);
      return { status: 200, data: view(sql.getAnalyst.get(id) as AnalystRow, true) };
    },
    async addPost(id: string, body: unknown) {
      const analyst = sql.getAnalyst.get(id) as AnalystRow | undefined;
      if (!analyst) return { status: 404, data: { error: "Analyst not found." } };
      const input = body as { text?: unknown; url?: unknown } | null;
      const text = typeof input?.text === "string" ? input.text.trim().slice(0, MAX_TEXT) : "";
      if (!text) return { status: 400, data: { error: "Paste the post text with the token address." } };
      let post: Post;
      if (analyst.platform === "x") {
        const status = xStatus(input?.url ?? text.match(/https?:\/\/\S+\/status\/\d+/)?.[0]);
        if (!status || status.handle.toLowerCase() !== analyst.handle.toLowerCase()) {
          return { status: 400, data: { error: `Share the post from @${analyst.handle} with its link.` } };
        }
        post = { url: `https://x.com/${analyst.handle}/status/${status.id}`, postedAt: status.postedAt, text };
      } else {
        return { status: 409, data: { error: "Telegram calls are imported from the channel. Tap refresh." } };
      }
      if (!parseCallText(text).mint) return { status: 422, data: { error: "No Solana token address found in this post." } };
      if (post.postedAt > now() + 60_000) return { status: 400, data: { error: "This post time is in the future." } };
      const added = addCall(analyst.id, post);
      await scorePending(id);
      return { status: added ? 201 : 200, data: view(sql.getAnalyst.get(id) as AnalystRow, true) };
    },
  };
}
