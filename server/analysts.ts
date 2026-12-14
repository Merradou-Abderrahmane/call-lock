import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { addressPattern, imageUrl, replayHourlyCloses, type Coin, type Market } from "./market.ts";

const HOUR = 3_600_000;
export const WINDOW_HOURS = 168;
/** Ticker calls are usually swing calls, so they are followed for 30 days. */
export const TICKER_WINDOW_HOURS = 720;
const MAX_TEXT = 2000;
const X_EPOCH = 1288834974657n;

export type Platform = "telegram" | "x";
export type Post = { url: string; postedAt: number; text: string };
export type ParsedCall = {
  mint: string | null;
  /** Set when the post calls one coin by ticker (for example $DUSK, #ARB or BTC in Arabic) and has no Solana mint. */
  ticker?: string | null;
  /** Price zones the post names as targets, low to high. The scorer uses the first one near the call price. */
  targetZones?: [number, number][];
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
  /** How long this call is followed, in hours. */
  windowHours?: number;
  complete: boolean;
  plan?: { status: string; events: { kind: string; at: number; price: number }[] };
  /** For a call with a target zone: which way it pointed, and whether a close reached the zone's near edge. */
  target?: { low: number; high: number; price: number; direction: "up" | "down"; hit: boolean;
    hoursToHit: number | null; progressPct: number };
  /** Return in the direction the call pointed (a fall counts as a gain for a call down). */
  outcomePct?: number;
  series: { at: number; price: number }[];
};
export type MarketSource = {
  resolve(mint: string): Promise<Market | null>;
  candles(market: Market, end: number): Promise<unknown[]>;
  resolveTicker?(symbol: string): Promise<Coin | null>;
  coinCandles?(coin: Coin, end: number): Promise<unknown[]>;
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

export type Picture = { bytes: Uint8Array; type: string };
const MAX_PICTURE = 512 * 1024;
/** Only Telegram's own picture hosts are fetched, so a page cannot point the server anywhere else. */
export function telegramImageHost(url: string) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)(telesco\.pe|telegram\.org|t\.me)$/.test(hostname);
  } catch {
    return false;
  }
}

/** Reads posts from Telegram's public channel preview (t.me/s/<channel>). */
export function parseTelegramPage(html: string, channel: string):
  { posts: Post[]; before: number | null; avatar: string | null } {
  const posts: Post[] = [];
  const blocks = html.split(/<div class="tgme_widget_message_wrap/).slice(1);
  for (const block of blocks) {
    const post = block.match(/data-post="([A-Za-z0-9_]+)\/(\d+)"/);
    const time = block.match(/<time[^>]*datetime="([^"]+)"/);
    if (!post || !time || post[1].toLowerCase() !== channel.toLowerCase()) continue;
    const postedAt = Date.parse(time[1]);
    // The post's own text; a reply also carries the quoted post in a "js-message_reply_text" block.
    const body = block.match(/<div class="tgme_widget_message_text(?:\s[^"]*)?\sjs-message_text(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/div>/);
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
  // The channel photo: the page's og:image, or the image in its header.
  const photo = html.match(/<meta property="og:image" content="([^"]+)"/) ??
    html.match(/class="tgme_page_photo_image[^"]*"[^>]*>\s*<img src="([^"]+)"/);
  return { posts, before: before ? Number(before[1]) : null, avatar: photo ? imageUrl(decode(photo[1])) : null };
}

// Common program and token-list addresses that show up in posts but are not calls.
const IGNORED = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "11111111111111111111111111111111",
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
]);

// Symbols that name a dollar stablecoin, a timeframe or trading shorthand, not a coin being called.
const NOT_COINS = new Set(["USD", "USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "PYUSD", "BUSD", "TP", "SL",
  "ATH", "ATL", "CEX", "DEX", "AI", "NFT", "DCA", "RSI", "MACD", "EMA", "SMA", "MA", "OI", "ETF", "LONG", "SHORT",
  "BUY", "SELL", "ENTRY", "TARGET", "STOP", "UPDATE", "ALERT", "NEW", "BREAKING", "NEWS", "PUMP", "DUMP", "GM"]);
// Coin names written out, in English hashtags or Arabic, mapped to their ticker.
const COIN_NAMES: [RegExp, string][] = [
  [/^(?:BITCOIN)$/, "BTC"], [/^(?:ETHEREUM)$/, "ETH"], [/^(?:SOLANA)$/, "SOL"],
  [/(?:بيتكوين|بتكوين)/, "BTC"], [/(?:إيثيريوم|ايثيريوم|إيثريوم|ايثريوم|الإيثر)/, "ETH"],
  [/سولانا/, "SOL"], [/ريبل/, "XRP"],
];
// Bidirectional marks that Arabic posts carry around numbers and words.
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

const named = (input: string) => {
  // A trading pair such as ETHUSD or SOLUSDT names its base coin.
  const symbol = input.match(/^([A-Z][A-Z0-9]{1,7}?)(?:USDT|USDC|USD|PERP)$/)?.[1] ?? input;
  return COIN_NAMES.find(([pattern]) => pattern.test(symbol))?.[1] ?? symbol;
};

/**
 * The coin a post calls when it has no Solana mint. In order: exactly one $cashtag; exactly one
 * #hashtag; an upper-case ticker in the post's first line; a coin named in Arabic in its first line.
 */
function findTicker(text: string): { ticker: string; explicit: boolean } | null {
  const distinct = (pattern: RegExp) => [...new Set([...text.matchAll(pattern)]
    .map(match => named(match[1].toUpperCase())).filter(symbol => !NOT_COINS.has(symbol)))];
  const cashtags = distinct(/(?<![A-Za-z0-9_$])\$([A-Za-z][A-Za-z0-9]{0,9})(?![A-Za-z0-9_])/g);
  if (cashtags.length === 1) return { ticker: cashtags[0], explicit: true };
  if (cashtags.length > 1) return null;
  const hashtags = distinct(/(?<![A-Za-z0-9_#])#([A-Za-z][A-Za-z0-9]{1,9})(?![A-Za-z0-9_])/g);
  if (hashtags.length === 1) return { ticker: hashtags[0], explicit: false };
  if (hashtags.length > 1) return null;
  const headline = text.split("\n").map(line => line.trim()).find(Boolean) ?? "";
  const upper = [...headline.matchAll(/(?<![A-Za-z0-9.])([A-Z][A-Z0-9]{1,9})(?![A-Za-z0-9])/g)]
    .map(match => named(match[1])).find(symbol => !NOT_COINS.has(symbol));
  if (upper) return { ticker: upper, explicit: false };
  const arabic = COIN_NAMES.find(([pattern]) => pattern.test(headline));
  return arabic ? { ticker: arabic[1], explicit: false } : null;
}

const PRICE = "\\$?\\s*([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+(?:\\.[0-9]+)?)(?![0-9]|[.,][0-9])\\s*([kK](?![A-Za-z]))?(?!\\s*[%xX×])\\s*\\$?";
const priceValue = (digits: string, thousands?: string) =>
  Number(digits.replace(/,/g, "")) * (thousands ? 1000 : 1);

/**
 * Price zones a post names as its target, in the order written: "TP 1.2", "target 3", "الهدف : 48K",
 * "هدفها 94 – 95$", "أستهدف مناطق 3$ – 3.5$" or "🎯 73,500 – 74,000$". Percentages are not prices.
 */
export function parseTargetZones(text: string): [number, number][] {
  const clean = text.replace(BIDI, "");
  const keyword = "(?:\\bTP\\s*[1-5]?|\\btargets?\\b|الهدف|هدفها|هدفه|هدفنا|هدفي|هدف|أستهدف|استهدف|نستهدف|🎯)";
  // "هدف 1: 1,642" numbers its targets: the index before the colon is not a price.
  const pattern = new RegExp(`${keyword}[^0-9$\\n%]{0,40}?(?:\\n[^0-9$\\n%]{0,10}?){0,3}(?:\\s*[1-5]\\s*[:：=]\\s*)?${PRICE}` +
    `(?:\\s*(?:[-–—/]|to|إلى|الى)\\s*${PRICE})?`, "giu");
  const zones: [number, number][] = [];
  for (const match of clean.matchAll(pattern)) {
    const first = priceValue(match[1], match[2]);
    const second = match[3] ? priceValue(match[3], match[4] ?? match[2]) : first;
    if (first > 0 && second > 0) zones.push([Math.min(first, second), Math.max(first, second)]);
  }
  return zones.slice(0, 6);
}

export function parseCallText(text: string): ParsedCall {
  const candidates = text.match(/(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g) ?? [];
  const mint = candidates.find(value => addressPattern.test(value) && !IGNORED.has(value) &&
    /[0-9]/.test(value) && /[a-z]/.test(value) && /[A-Z]/.test(value)) ?? null;
  // Without a mint, a post that names one coin is a call on it. A $cashtag names it outright;
  // a hashtag, a headline ticker or an Arabic coin name counts only with a price target.
  // A post naming several coins (a recap, a watchlist) is not a single call.
  const zones = parseTargetZones(text);
  const found = mint ? null : findTicker(text);
  const ticker = found && (found.explicit || zones.length) ? found.ticker : null;
  const number = "\\$?([0-9]{1,3}(?:,[0-9]{3})+(?:\\.[0-9]+)?|[0-9]+(?:\\.[0-9]+)?(?:e[+-]?[0-9]+)?)(?![0-9]|[.,][0-9])";
  const value = (digits: string) => Number(digits.replace(/,/g, ""));
  const entry = text.match(new RegExp(`\\b(?:entry|buy(?: zone)?)\\s*[:=@]?\\s*${number}(?:\\s*[-–]\\s*${number})?`, "i"));
  const targets = [...text.matchAll(new RegExp(`\\b(?:TP|target)\\s*[1-5]?\\s*[:=]?\\s*${number}`, "gi"))]
    .map(match => value(match[1])).filter(level => level > 0).slice(0, 3);
  const stop = text.match(new RegExp(`\\b(?:SL|stop(?:\\s*loss)?)\\s*[:=]?\\s*${number}`, "i"));
  // Arabic levels: "دخول: 1,547 – 1,560" for the entry and "ستوب: 1,529" or "وقف الخسارة" for the stop.
  const clean = text.replace(BIDI, "");
  const arabicEntry = entry ? null : clean.match(new RegExp(`(?:دخول|الدخول|منطقة الشراء)[^0-9$\\n]{0,30}?[:：]?\\s*${PRICE}(?:\\s*[-–—/]\\s*${PRICE})?`, "u"));
  const arabicStop = stop ? null : clean.match(new RegExp(`(?:ستوب|وقف الخسارة|الوقف|وقف)[^0-9$\\n]{0,30}?[:：]?\\s*${PRICE}`, "u"));
  const low = entry ? value(entry[1]) : arabicEntry ? priceValue(arabicEntry[1], arabicEntry[2]) : null;
  const high = entry ? value(entry[2] ?? entry[1])
    : arabicEntry ? (arabicEntry[3] ? priceValue(arabicEntry[3], arabicEntry[4] ?? arabicEntry[2]) : low) : null;
  return {
    mint,
    ticker,
    entryLow: low && high ? Math.min(low, high) : null,
    entryHigh: low && high ? Math.max(low, high) : null,
    // A long setup written in Arabic (entry below its targets) is replayed as a plan, like "Entry / TP / SL".
    targets: targets.length || !arabicEntry || !high || !zones.length || zones[0][0] <= high ? targets
      : zones.map(zone => zone[0]).filter(value => value > high).slice(0, 3),
    stop: stop ? value(stop[1]) : arabicStop ? priceValue(arabicStop[1], arabicStop[2]) : null,
    ...(ticker && zones.length ? { targetZones: zones } : {}),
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
    windowHours,
    complete: now >= windowEndsAt + HOUR,
    series: closes,
  };
  const zone = call.targetZones?.find(([low, high]) =>
    low >= first.price / 3 && high <= first.price * 3 && (high < first.price || low > first.price));
  if (zone) {
    const direction = zone[1] < first.price ? "down" : "up";
    const price = direction === "down" ? zone[1] : zone[0];
    const reached = closes.find(point => direction === "down" ? point.price <= price : point.price >= price);
    const best = direction === "down" ? low.price : peak.price;
    score.target = {
      low: zone[0],
      high: zone[1],
      price,
      direction,
      hit: Boolean(reached),
      hoursToHit: reached ? Math.round((reached.at - first.at) / HOUR) : null,
      progressPct: Math.max(0, Math.min(100, round((best - first.price) / (price - first.price) * 100, 1))),
    };
    score.outcomePct = direction === "down" ? round(-score.returnPct, 1) : score.returnPct;
  }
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

/** Whether the parsed post names something the scorer can price. */
export const isCall = (call: ParsedCall) => Boolean(call.mint || call.ticker);

export function summarize(scores: CallScore[]) {
  const sorted = scores.map(score => score.peakMultiple).sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  const median = sorted.length === 0 ? null
    : sorted.length % 2 ? sorted[middle] : round((sorted[middle - 1] + sorted[middle]) / 2, 3);
  const closed = scores.filter(score => score.complete);
  const outcome = (score: CallScore) => score.outcomePct ?? score.returnPct;
  // A call with a target zone succeeds when a close reaches the zone; any other call when it reaches 2x.
  // A call counts once it has succeeded or its window has closed.
  const succeeded = (score: CallScore) => score.target ? score.target.hit : score.peakMultiple >= 2;
  const decided = scores.filter(score => succeeded(score) || score.complete);
  const targeted = scores.filter(score => score.target);
  const targetDecided = targeted.filter(score => score.target!.hit || score.complete);
  return {
    scored: scores.length,
    medianPeakMultiple: median,
    hit2xRate: scores.length ? round(scores.filter(score => score.peakMultiple >= 2).length / scores.length, 3) : null,
    targetCalls: targeted.length,
    targetHitRate: targetDecided.length
      ? round(targetDecided.filter(score => score.target!.hit).length / targetDecided.length, 3) : null,
    hitRate: decided.length ? round(decided.filter(succeeded).length / decided.length, 3) : null,
    winRate: closed.length ? round(closed.filter(score => outcome(score) > 0).length / closed.length, 3) : null,
    avgReturnPct: closed.length ? round(closed.reduce((sum, score) => sum + outcome(score), 0) / closed.length, 1) : null,
  };
}

// ---------- Storage and routes ----------

type CallRow = {
  id: string; analyst_id: string; source_url: string; posted_at: number; text: string;
  mint: string | null; parsed: string; market: string | null; status: string; score: string | null;
};
type AnalystRow = {
  id: string; platform: Platform; handle: string; added_at: number; imported_at: number | null;
  avatar_url?: string | null;
};

export function createAnalystStore(db: DatabaseSync, market: MarketSource, options: {
  fetchPage?: (url: string) => Promise<string>;
  fetchImage?: (url: string) => Promise<Picture>;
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
  const columns = db.prepare("PRAGMA table_info(analysts)").all() as { name: string }[];
  if (!columns.some(column => column.name === "avatar_url")) db.exec("ALTER TABLE analysts ADD COLUMN avatar_url TEXT");
  // Markets stored before logos were kept are looked up again on the next view.
  db.exec(`UPDATE analyst_calls SET market = NULL, status = 'pending' WHERE market IS NOT NULL
    AND json_type(market, '$.image') IS NULL`);
  // Ticker calls scored before they were followed for 30 days are reopened, so the next view rescores them.
  db.prepare(`UPDATE analyst_calls SET status = 'open' WHERE mint IS NULL AND status = 'closed'
    AND json_extract(score, '$.windowEndsAt') - posted_at < ?`).run(TICKER_WINDOW_HOURS * HOUR);
  const now = options.now ?? Date.now;
  const fetchPage = options.fetchPage ?? (async (url: string) => {
    const response = await fetch(url, {
      headers: { "user-agent": "CallLock/0.1 (+https://calllock.merradou.com)", accept: "text/html" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Telegram answered ${response.status}.`);
    return response.text();
  });

  // Telegram's picture links expire, so the API serves the channel picture itself and finds a fresh link when needed.
  const fetchImage = options.fetchImage ?? (async (url: string): Promise<Picture> => {
    if (!telegramImageHost(url)) throw new Error("Not a Telegram picture.");
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/")) throw new Error(`Telegram answered ${response.status}.`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_PICTURE) throw new Error("Picture is too large.");
    return { bytes, type };
  });
  const pictures = new Map<string, Picture & { at: number }>();

  const sql = {
    insertAnalyst: db.prepare("INSERT INTO analysts (id, platform, handle, added_at) VALUES (?, ?, ?, ?)"),
    findAnalyst: db.prepare("SELECT * FROM analysts WHERE platform = ? AND handle = ? COLLATE NOCASE"),
    getAnalyst: db.prepare("SELECT * FROM analysts WHERE id = ?"),
    listAnalysts: db.prepare("SELECT * FROM analysts ORDER BY added_at DESC LIMIT 200"),
    imported: db.prepare("UPDATE analysts SET imported_at = ? WHERE id = ?"),
    avatar: db.prepare("UPDATE analysts SET avatar_url = ? WHERE id = ?"),
    insertCall: db.prepare(`INSERT OR IGNORE INTO analyst_calls
      (id, analyst_id, source_url, posted_at, text, mint, parsed, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    calls: db.prepare("SELECT * FROM analyst_calls WHERE analyst_id = ? ORDER BY posted_at DESC LIMIT 200"),
    toScore: db.prepare(`SELECT * FROM analyst_calls WHERE analyst_id = ? AND status IN ('pending', 'open')
      ORDER BY posted_at DESC LIMIT ?`),
    callByUrl: db.prepare("SELECT id, text, parsed FROM analyst_calls WHERE source_url = ?"),
    deleteCall: db.prepare("DELETE FROM analyst_calls WHERE id = ?"),
    reparse: db.prepare(`UPDATE analyst_calls SET text = ?, mint = ?, parsed = ?, market = NULL, status = 'pending',
      score = NULL WHERE id = ?`),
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
    const text = post.text.slice(0, MAX_TEXT);
    // A post seen before is read again, so a better parser corrects the calls it already holds.
    const known = sql.callByUrl.get(post.url) as { id: string; text: string; parsed: string } | undefined;
    if (known) {
      if (!isCall(parsed)) sql.deleteCall.run(known.id);
      else if (known.text !== text || known.parsed !== JSON.stringify(parsed)) {
        sql.reparse.run(text, parsed.mint, JSON.stringify(parsed), known.id);
      }
      return false;
    }
    if (!isCall(parsed)) return false;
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
      if (page === 0 && result.avatar) sql.avatar.run(result.avatar, analyst.id);
      for (const post of result.posts) {
        if (isCall(parseCallText(post.text))) found++;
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
          const ticker = !row.mint && parsed.ticker ? parsed.ticker : null;
          if (ticker && (!market.resolveTicker || !market.coinCandles)) continue;
          const found: Market | Coin | null = row.market ? JSON.parse(row.market)
            : ticker ? await cached(`coin2:${ticker}`, true, () => market.resolveTicker!(ticker))
            : await cached(`pool2:${row.mint}`, true, () => market.resolve(row.mint!));
          if (!found) {
            sql.setScore.run(null, "unresolved", null, row.id);
            continue;
          }
          const at = now();
          const hours = "kind" in found ? TICKER_WINDOW_HOURS : WINDOW_HOURS;
          const end = Math.min(at, row.posted_at + (hours + 1) * HOUR);
          const done = at >= row.posted_at + (hours + 1) * HOUR;
          const hour = Math.floor(end / HOUR);
          const candles = "kind" in found
            ? await cached(`chart:${found.id}:${hour}`, done, () => market.coinCandles!(found, end))
            : await cached(`ohlcv:${found.pool}:${found.side}:${hour}`, done, () => market.candles(found, end));
          const score = scoreCall({ postedAt: row.posted_at, ...parsed }, candles, at, hours);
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
    const name = (row: CallRow) => {
      if (!row.market) return null;
      const found = JSON.parse(row.market) as Market | Coin;
      return "kind" in found ? `${found.name} (${found.symbol})` : found.name;
    };
    const symbolOf = (row: CallRow) => {
      const found = row.market ? JSON.parse(row.market) as Market | Coin : null;
      if (found && "kind" in found) return found.symbol;
      return (JSON.parse(row.parsed) as ParsedCall).ticker ?? found?.name.split(" / ")[0] ?? null;
    };
    const recentCoins = (list: CallRow[]) => {
      const seen = new Map<string, { symbol: string; image: string | null }>();
      for (const row of list) {
        const symbol = symbolOf(row)?.toUpperCase();
        if (!symbol || seen.has(symbol)) continue;
        const found = row.market ? JSON.parse(row.market) as Market | Coin : null;
        seen.set(symbol, { symbol, image: found?.image ?? null });
        if (seen.size === 5) break;
      }
      return [...seen.values()];
    };
    return {
      id: analyst.id,
      platform: analyst.platform,
      handle: analyst.handle,
      url: profileUrl(analyst.platform, analyst.handle),
      addedAt: analyst.added_at,
      importedAt: analyst.imported_at,
      avatarUrl: analyst.platform === "x" ? `https://unavatar.io/x/${encodeURIComponent(analyst.handle)}`
        : analyst.avatar_url ? `/v1/analysts/${analyst.id}/avatar` : null,
      coins: recentCoins(rows),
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
          ticker: (JSON.parse(row.parsed) as ParsedCall).ticker ?? null,
          call: JSON.parse(row.parsed) as ParsedCall,
          pool: name(row),
          symbol: symbolOf(row),
          image: row.market ? (JSON.parse(row.market) as Market | Coin).image ?? null : null,
          status: row.status,
          score,
        };
      }) : undefined,
      windowHours: WINDOW_HOURS,
      tickerWindowHours: TICKER_WINDOW_HOURS,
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
    /** The Telegram channel picture, kept for six hours. */
    async avatar(id: string): Promise<{ status: number; picture?: Picture; data?: unknown }> {
      const analyst = sql.getAnalyst.get(id) as AnalystRow | undefined;
      if (!analyst || analyst.platform !== "telegram") return { status: 404, data: { error: "Picture not found." } };
      const cached = pictures.get(id);
      if (cached && now() - cached.at < 6 * 3_600_000) return { status: 200, picture: cached };
      let picture: Picture | null = null;
      if (analyst.avatar_url) picture = await fetchImage(analyst.avatar_url).catch(() => null);
      if (!picture) {
        try {
          const fresh = parseTelegramPage(await fetchPage(profileUrl("telegram", analyst.handle)), analyst.handle).avatar;
          if (fresh) {
            sql.avatar.run(fresh, id);
            picture = await fetchImage(fresh);
          }
        } catch {
          picture = null;
        }
      }
      if (picture) {
        pictures.set(id, { ...picture, at: now() });
        return { status: 200, picture };
      }
      return cached ? { status: 200, picture: cached } : { status: 404, data: { error: "Picture not found." } };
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
      if (!text) return { status: 400, data: { error: "Paste the post text with the token address or $ticker." } };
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
      if (!isCall(parseCallText(text))) {
        return { status: 422, data: { error: "This post names no Solana token address and no single $ticker." } };
      }
      if (post.postedAt > now() + 60_000) return { status: 400, data: { error: "This post time is in the future." } };
      const added = addCall(analyst.id, post);
      await scorePending(id);
      return { status: added ? 201 : 200, data: view(sql.getAnalyst.get(id) as AnalystRow, true) };
    },
  };
}
