import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { test } from "node:test";
import { createCallServer } from "./index.ts";
import { parseCallText, parseHandle, parseTelegramPage, scoreCall, xStatus } from "./analysts.ts";
import type { Market } from "./market.ts";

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
  ], 40), "GemCalls_");
  assert.equal(result.before, 40);
  assert.equal(result.posts.length, 2);
  assert.equal(result.posts[0].url, "https://t.me/GemCalls_/41");
  assert.equal(result.posts[0].postedAt, Date.parse("2026-12-01T10:15:00Z"));
  assert.match(result.posts[0].text, /New gem & fresh\nCA: link/);
  assert.equal(parseCallText(result.posts[0].text).mint, mint);
  assert.equal(parseCallText(result.posts[1].text).mint, null);
});

test("reads levels from a call and ignores SOL and USDC addresses", () => {
  const call = parseCallText(`$WIF EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v ${mint}\nEntry 0.010-0.012\nTP1 0.02 TP2 0.03\nSL 0.008`);
  assert.deepEqual(call, { mint, entryLow: 0.01, entryHigh: 0.012, targets: [0.02, 0.03], stop: 0.008 });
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
  const server = createCallServer({
    now: () => now,
    market: {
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
      return page("GemCalls_", [{ id: 7, at: new Date(postedAt).toISOString(), html: `CA ${mint}` }]);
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
  assert.equal(candleRequests, 1, "a finished window is cached");

  const x = await (await post("/v1/analysts", { platform: "x", handle: "ansem" })).json();
  assert.equal((await post(`/v1/analysts/${x.id}/calls`, { text: `aping ${mint}`,
    url: "https://x.com/someoneelse/status/1866000000000000000" })).status, 400);
  const shared = await post(`/v1/analysts/${x.id}/calls`, { text: `aping ${mint} https://x.com/ansem/status/1866000000000000000` });
  assert.equal(shared.status, 201);
  const xProfile = await shared.json();
  assert.equal(xProfile.calls[0].sourceUrl, "https://x.com/ansem/status/1866000000000000000");
  const list = await (await fetch(`${base}/v1/analysts`)).json();
  assert.equal(list.analysts.length, 2);
});
