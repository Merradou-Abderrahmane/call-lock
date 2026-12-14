import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { createCallServer } from "./index.ts";
import { parseCallText, parseHandle, parseTelegramPage, scoreCall, summarize, telegramImageHost, xStatus } from "./analysts.ts";
import { coinChartToRows, type Coin, type Market } from "./market.ts";

const hour = 3_600_000;
const mint = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

function page(channel: string, posts: { id: number; at: string; html: string }[], before?: number) {
  return `<html><body><section class="tgme_channel_history js-message_history">` +
    (before ? `<div class="tme_messages_more_wrap"><a href="/s/${channel}?before=${before}" class="tme_messages_more js-messages_more" data-before="${before}"></a></div>` : "") +
    posts.map(post => `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="${channel}/${post.id}" data-view="x">
      <div class="tgme_widget_message_bubble"><div class="tgme_widget_message_text js-message_text" dir="auto">${post.html}</div>
      <div class="tgme_widget_message_footer"><span class="tgme_widget_message_meta"><a class="tgme_widget_message_date" href="https://t.me/${channel}/${post.id}"><time datetime="${post.at}" class="time">12:00</time></a></span></div></div></div></div>`).join("") +
    `</section></body></html>`;
}

test("reads handles, X post times and Telegram posts", () => {
  assert.deepEqual(parseHandle("telegram", "https://t.me/s/GemCalls_"), { platform: "telegram", handle: "GemCalls_" });
  assert.deepEqual(parseHandle("x", "@ansem"), { platform: "x", handle: "ansem" });
  assert.equal(parseHandle("x", "a-b"), null);
  assert.equal(parseHandle("mastodon", "ansem"), null);
  const status = xStatus("https://x.com/ansem/status/1866000000000000000?s=20");
  assert.equal(status?.handle, "ansem");
  assert.equal(status?.postedAt, Number((1866000000000000000n >> 22n) + 1288834974657n));
  const result = parseTelegramPage(page("GemCalls_", [
    { id: 41, at: "2026-12-01T10:15:00+00:00", html: `New gem &amp; fresh<br/>CA: <a href="https://pump.fun/coin/${mint}">link</a>` },
    { id: 42, at: "2026-12-01T12:00:00+00:00", html: "gm" },
  ], 40).replace('<div class="tgme_widget_message_text js-message_text" dir="auto">gm',
    `<a class="tgme_widget_message_reply"><div class="tgme_widget_message_text js-message_reply_text" dir="auto">CA ${mint}</div></a>` +
    '<div class="tgme_widget_message_text js-message_text" dir="auto">gm'), "GemCalls_");
  assert.equal(result.before, 40);
  assert.equal(result.posts.length, 2);
  assert.equal(result.posts[0].url, "https://t.me/GemCalls_/41");
  assert.equal(result.posts[0].postedAt, Date.parse("2026-12-01T10:15:00Z"));
  assert.match(result.posts[0].text, /New gem & fresh\nCA: link/);
  assert.equal(parseCallText(result.posts[0].text).mint, mint);
  assert.equal(parseCallText(result.posts[1].text).mint, null, "a reply's quoted post is not its text");
  assert.equal(result.avatar, null);
  const withPhoto = parseTelegramPage('<meta property="og:image" content="https://cdn4.telesco.pe/file/a.jpg?x=1&amp;y=2">' +
    page("GemCalls_", []), "GemCalls_");
  assert.equal(withPhoto.avatar, "https://cdn4.telesco.pe/file/a.jpg?x=1&y=2");
  assert.equal(parseTelegramPage('<meta property="og:image" content="javascript:alert(1)">', "GemCalls_").avatar, null);
  assert.equal(telegramImageHost("https://cdn4.telesco.pe/file/a.jpg"), true);
  assert.equal(telegramImageHost("https://evil.example/telesco.pe.jpg"), false);
  assert.equal(telegramImageHost("http://cdn4.telesco.pe/a.jpg"), false);
});

test("reads levels from a call and ignores SOL and USDC addresses", () => {
  const call = parseCallText(`$WIF EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v ${mint}\nEntry 0.010-0.012\nTP1 0.02 TP2 0.03\nSL 0.008`);
  assert.deepEqual(call, { mint, ticker: null, entryLow: 0.01, entryHigh: 0.012, targets: [0.02, 0.03], stop: 0.008 });
});

test("reads ticker calls and their target zones, in English and Arabic", () => {
  const read = (text: string) => {
    const call = parseCallText(text);
    return { ticker: call.ticker, zones: call.targetZones ?? [] };
  };
  assert.deepEqual(read("$DUSK looking strong"), { ticker: "DUSK", zones: [] });
  assert.deepEqual(read("$DUSK +102% $REZ +40% $MORPHO +20%"), { ticker: null, zones: [] }, "a recap of several coins is not a call");
  assert.deepEqual(read("$USDT dominance up, $ETH next. Target 4,200"), { ticker: "ETH", zones: [[4200, 4200]] });
  assert.deepEqual(read("🚨 تحديث | ETHUSD (4H)\nالهدف 2,100"), { ticker: "ETH", zones: [[2100, 2100]] });
  assert.deepEqual(parseCallText("ETHUSD\n🎯 Target 1: $1,833\n🎯 Target 2: $1,765").targets, [1833, 1765]);
  const levels = parseCallText("ETH\n • 🟢 دخول: 1,547 – 1,560\n • 🎯 هدف 1: 1,642\n • 🎯 هدف 2: 1,663\n • 🔴 ستوب: 1,529 اغلاق 1h");
  assert.deepEqual([levels.ticker, levels.entryLow, levels.entryHigh, levels.stop, levels.targetZones, levels.targets],
    ["ETH", 1547, 1560, 1529, [[1642, 1642], [1663, 1663]], [1642, 1663]], "numbered Arabic targets skip their index");
  const rif = parseCallText("#rif $rif ✍️\n\nالدخول من السعر الحالي : 0.0370\nالوقف اغلاق يوم اسفل : 0.0328 🛑\nالهدف : 0.0810 🟢");
  assert.deepEqual([rif.ticker, rif.entryLow, rif.stop, rif.targetZones, rif.targets], ["RIF", 0.037, 0.0328, [[0.081, 0.081]], [0.081]]);
  assert.equal(parseCallText("بديت اجمع بعملة : $EIGEN\nهدفي فيها لايتجاوز 1x").targetZones, undefined, "1x is a multiple, not a price");
  assert.deepEqual(read("🟢 NEAR | 1D\n\nالهدف التالي سيكون 3.80$"), { ticker: "NEAR", zones: [[3.8, 3.8]] });
  assert.deepEqual(read("\u200f📌 تحديث البتكوين\nUSDT.D هدفها 7.34% – 7.40%\nوهدفها بين:\n\n\u200f🎯 73,500 – 74,000$"),
    { ticker: "BTC", zones: [[73500, 74000]] }, "percentages are not prices");
  assert.deepEqual(read("البيتكوين ارتد إلى 60K\n\nالهدف : 48K."), { ticker: "BTC", zones: [[48000, 48000]] });
  assert.deepEqual(read("🟣 تحليل سولانا | SOL\n🎯 45 / 40$"), { ticker: "SOL", zones: [[40, 45]] });
  assert.deepEqual(read("تصحيح INJ لم ينتهِ، وما زلت أستهدف مناطق 3$ – 3.5$"), { ticker: "INJ", zones: [[3, 3.5]] });
  assert.deepEqual(read("🚨 البيتكوين سقط 🚨\nالسيناريو التالي: 81K / 82K"), { ticker: null, zones: [] },
    "a coin named without a target is not a call");
  assert.deepEqual(read("🟡 تحليل الذهب | فريم 15M & 1H\nالهدف 4560"), { ticker: null, zones: [] }, "gold is not a coin");
});

test("turns CoinGecko price points into hourly closes", () => {
  const rows = coinChartToRows({
    prices: [[10 * hour + 60_000, 100], [10 * hour + 3_500_000, 101], [11 * hour + 5, 99], [12 * hour, -1]],
    total_volumes: [[10 * hour + 60_000, 5e6]],
  });
  assert.deepEqual(rows, [[36_000, 101, 101, 101, 101, 5e6], [39_600, 99, 99, 99, 99, 1]]);
});

test("scores a target call in the direction it points", () => {
  const postedAt = 10 * hour + 15 * 60_000;
  const bar = (n: number, close: number) => [n * 3600, close, close, close, close, 5];
  const rows = [bar(10, 60_000), bar(11, 57_000), bar(12, 49_500), bar(13, 47_900), bar(14, 52_000)];
  const call = { postedAt, mint: null, ticker: "BTC", entryLow: null, entryHigh: null, targets: [], stop: null };
  const down = scoreCall({ ...call, targetZones: [[94, 95], [48_000, 48_000]] }, rows, 15 * hour, 24)!;
  assert.deepEqual({ ...down.target }, { low: 48_000, high: 48_000, price: 48_000, direction: "down", hit: true,
    hoursToHit: 3, progressPct: 100 });
  assert.equal(down.outcomePct, 13.3);
  const up = scoreCall({ ...call, targetZones: [[86_000, 88_000]] }, rows, 15 * hour, 24)!;
  assert.equal(up.target!.direction, "up");
  assert.equal(up.target!.hit, false);
  assert.equal(up.target!.progressPct, 0);
  assert.equal(summarize([down, { ...up, complete: true }]).targetHitRate, 0.5);
});

test("follows a slow target call for 30 days", () => {
  const bar = (n: number, close: number) => [n * 3600, close, close, close, close, 5];
  const rows = Array.from({ length: 400 }, (_, n) => bar(n, n < 300 ? 60_000 : 47_000));
  const call = { postedAt: 15 * 60_000, mint: null, ticker: "BTC", entryLow: null, entryHigh: null, targets: [],
    stop: null, targetZones: [[48_000, 48_000]] as [number, number][] };
  assert.equal(scoreCall(call, rows, 500 * hour, 168)!.target!.hit, false);
  const slow = scoreCall(call, rows, 500 * hour, 720)!;
  assert.equal(slow.target!.hit, true);
  assert.equal(slow.windowHours, 720);
  assert.equal(slow.complete, false);
});

test("scores a call from the first hourly close after the post", () => {
  const postedAt = 10 * hour + 15 * 60_000;
  const bar = (n: number, close: number) => [n * 3600, close, close, close, close, 5];
  const rows = [bar(9, 1), bar(10, 1), bar(11, 1.5), bar(12, 2.4), bar(13, 0.9), bar(14, 1.2)];
  const score = scoreCall({ postedAt, mint, entryLow: null, entryHigh: null, targets: [], stop: null }, rows, 15 * hour, 24)!;
  assert.equal(score.calledAt, 11 * hour);
  assert.equal(score.callPrice, 1);
  assert.equal(score.peakMultiple, 2.4);
  assert.equal(score.hoursToPeak, 2);
  assert.equal(score.drawdownPct, -10);
  assert.equal(score.returnPct, 20);
  assert.equal(score.complete, false);
  assert.equal(scoreCall({ postedAt, mint, entryLow: null, entryHigh: null, targets: [], stop: null }, [], 15 * hour), null);
});

test("adds a Telegram analyst, imports calls, scores them and takes X calls by link", async (t) => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const postedAt = now - 200 * hour;
  const market: Market = { mint, pool: "11111111111111111111111111111111", name: "GEM / SOL", side: "base" };
  let candleRequests = 0;
  let pageLoads = 0;
  const server = createCallServer({
    now: () => now,
    market: {
      resolveTicker: async (symbol: string): Promise<Coin | null> =>
        symbol === "BTC" ? { kind: "coin", id: "bitcoin", symbol: "BTC", name: "Bitcoin",
          image: "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png" } : null,
      coinCandles: async (_coin: Coin, end: number) => {
        const rows = [];
        const from = Date.parse("2024-12-07T00:00:00Z");
        for (let at = from; at < end && at < from + 200 * hour; at += hour) rows.push([at / 1000, 1, 1, 1, 60_000 - (at - from) / hour * 100, 1]);
        return rows;
      },
      resolve: async () => market,
      candles: async (_market, end) => {
        candleRequests++;
        const rows = [];
        for (let at = Math.floor(postedAt / hour) * hour; at < end; at += hour) {
          const n = (at - postedAt) / hour;
          rows.push([at / 1000, 1, 1, 1, n < 20 ? 1 + n / 10 : 1.5, 3]);
        }
        return rows;
      },
    },
    fetchPage: async (url) => {
      assert.match(url, /^https:\/\/t\.me\/s\/GemCalls_/);
      return `<meta property="og:image" content="https://cdn4.telesco.pe/file/${pageLoads++ ? "fresh" : "old"}.jpg">` +
        page("GemCalls_", [{ id: 7, at: new Date(postedAt).toISOString(), html: `CA ${mint}` }]);
    },
    fetchImage: async (url) => {
      if (!url.endsWith("fresh.jpg")) throw new Error("expired");
      return { bytes: new Uint8Array([1, 2, 3]), type: "image/jpeg" };
    },
  });
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  assert.equal((await post("/v1/analysts", { platform: "telegram", handle: "no" })).status, 400);
  const created = await post("/v1/analysts", { platform: "telegram", handle: "@GemCalls_" });
  assert.equal(created.status, 201);
  const profile = await created.json();
  assert.equal(profile.imported.added, 1);
  assert.equal(profile.calls[0].status, "closed");
  assert.equal(profile.calls[0].score.peakMultiple, 2.9);
  assert.equal(profile.stats.hit2xRate, 1);
  assert.equal(profile.attribution, "Data by CoinGecko API");
  assert.equal((await fetch(`${base}/v1/analysts/${profile.id}`)).status, 200);
  assert.equal(profile.avatarUrl, `/v1/analysts/${profile.id}/avatar`);
  const picture = await fetch(base + profile.avatarUrl);
  assert.equal(picture.status, 200, "an expired picture link is found again");
  assert.equal(picture.headers.get("content-type"), "image/jpeg");
  assert.deepEqual([...new Uint8Array(await picture.arrayBuffer())], [1, 2, 3]);
  assert.equal(candleRequests, 1, "a finished window is cached");

  const x = await (await post("/v1/analysts", { platform: "x", handle: "ansem" })).json();
  assert.equal((await post(`/v1/analysts/${x.id}/calls`, { text: `aping ${mint}`,
    url: "https://x.com/someoneelse/status/1866000000000000000" })).status, 400);
  const shared = await post(`/v1/analysts/${x.id}/calls`, { text: `aping ${mint} https://x.com/ansem/status/1866000000000000000` });
  assert.equal(shared.status, 201);
  const xProfile = await shared.json();
  assert.equal(xProfile.avatarUrl, "https://unavatar.io/x/ansem");
  assert.ok(Array.isArray(xProfile.coins));
  assert.equal(xProfile.calls[0].sourceUrl, "https://x.com/ansem/status/1866000000000000000");
  const list = await (await fetch(`${base}/v1/analysts`)).json();
  assert.equal(list.analysts.length, 2);

  const ticker = await post(`/v1/analysts/${x.id}/calls`, {
    text: "$BTC heading to 48K. Target 48K", url: "https://x.com/ansem/status/1866000000000000001" });
  assert.equal(ticker.status, 201);
  const tickerCall = (await ticker.json()).calls.find((call: { ticker: string | null }) => call.ticker === "BTC");
  assert.equal(tickerCall.pool, "Bitcoin (BTC)");
  assert.equal(tickerCall.symbol, "BTC");
  assert.equal(tickerCall.image, "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png");
  assert.equal(tickerCall.score.target.direction, "down");
  assert.equal(tickerCall.score.target.hit, true);
  assert.equal(tickerCall.score.windowHours, 720);
  const coins = (await (await fetch(`${base}/v1/analysts`)).json()).analysts
    .find((analyst: { id: string }) => analyst.id === x.id).coins;
  assert.deepEqual(coins.find((coin: { symbol: string }) => coin.symbol === "BTC"), { symbol: "BTC", image: "https://coin-images.coingecko.com/coins/images/1/large/bitcoin.png" });
  assert.equal((await post(`/v1/analysts/${x.id}/calls`, { text: "$A $B $C recap",
    url: "https://x.com/ansem/status/1866000000000000002" })).status, 422);
});
