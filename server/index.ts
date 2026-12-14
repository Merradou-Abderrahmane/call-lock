import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createChallenge, parseTerms, readDevnetTransaction, signaturePattern, verifyPublication,
  type Challenge, type Cluster, type PublishedCall } from "./calls.ts";
import { createMarketProvider, replayHourlyCloses } from "./market.ts";
import { createAnalystStore, type Picture } from "./analysts.ts";

const defaultRpc = "https://api.devnet.solana.com";

function isLoopbackUrl(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    return (url.protocol === "http:" || url.protocol === "https:") &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}
const idPattern = /^[0-9a-f-]{36}$/;
const expiryRetention = 24 * 3_600_000;

function reply(response: ServerResponse, status: number, data: unknown) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(data));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) {
      request.resume();
      throw new Error("Request exceeds 8 KiB.");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createCallServer(options: {
  coinGeckoKey?: string;
  databasePath?: string;
  rpcUrl?: string;
  market?: ReturnType<typeof createMarketProvider>;
  transaction?: typeof readDevnetTransaction;
  cluster?: Cluster;
  fetchPage?: (url: string) => Promise<string>;
  fetchImage?: (url: string) => Promise<Picture>;
  now?: () => number;
} = {}) {
  const cluster = options.cluster ?? "devnet";
  if (cluster === "localnet" && !isLoopbackUrl(options.rpcUrl)) {
    throw new Error("A localnet server needs a loopback RPC URL such as http://127.0.0.1:8899.");
  }
  const db = new DatabaseSync(options.databasePath ?? ":memory:");
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS calls (
      id TEXT PRIMARY KEY,
      challenge TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      signature TEXT UNIQUE,
      published TEXT
    ) STRICT;
  `);
  const get = db.prepare("SELECT challenge, published FROM calls WHERE id = ?");
  const insert = db.prepare("INSERT INTO calls (id, challenge, expires_at) VALUES (?, ?, ?)");
  const publish = db.prepare("UPDATE calls SET signature = ?, published = ? WHERE id = ? AND published IS NULL");
  const prune = db.prepare("DELETE FROM calls WHERE published IS NULL AND expires_at < ?");
  const market = options.market ?? createMarketProvider(options.coinGeckoKey ?? "");
  const transaction = options.transaction ?? readDevnetTransaction;
  const rpcUrl = options.rpcUrl ?? defaultRpc;
  const analysts = createAnalystStore(db, market, { fetchPage: options.fetchPage, fetchImage: options.fetchImage, now: options.now });
  let window = 0;
  let budget = 0;

  const server = createServer(async (request, response) => {
    const path = request.url?.split("?", 1)[0] ?? "";
    const method = request.method;
    if (method === "GET" && path === "/health") return reply(response, 200, { status: "ok" });
    const now = Date.now();
    const minute = Math.floor(now / 60_000);
    if (minute !== window) {
      window = minute;
      budget = 0;
    }
    if (++budget > 90) return reply(response, 429, { error: "Too many requests. Try again shortly." });

    try {
      if (method === "POST" && path === "/v1/challenges") {
        const parsed = parseTerms(await readJson(request).catch(() => null));
        if (!parsed) return reply(response, 400, { error: "Check the wallet, mint, USD levels and duration." });
        const pool = await market.resolve(parsed.terms.mint);
        if (!pool) return reply(response, 422, { error: "CoinGecko has no supported pool for this mint." });
        prune.run(now - expiryRetention);
        const challenge = createChallenge(parsed.terms, parsed.wallet, pool, now, cluster);
        insert.run(challenge.id, JSON.stringify(challenge), challenge.expiresAt);
        return reply(response, 201, challenge);
      }

      const [, v1, resource, id, action, extra] = path.split("/");
      if (v1 === "v1" && resource === "analysts" && extra === undefined) {
        const send = (result: { status: number; data: unknown }) => reply(response, result.status, result.data);
        if (id === undefined || id === "") {
          if (method === "GET") return send(analysts.list());
          if (method === "POST") return send(await analysts.add(await readJson(request).catch(() => null)));
        } else if (idPattern.test(id)) {
          if (method === "GET" && action === undefined) return send(await analysts.get(id));
          if (method === "GET" && action === "avatar") {
            const result = await analysts.avatar(id);
            if (!result.picture) return send({ status: result.status, data: result.data });
            response.writeHead(200, { "content-type": result.picture.type, "cache-control": "public, max-age=21600" });
            return response.end(result.picture.bytes);
          }
          if (method === "POST" && action === "refresh") return send(await analysts.refresh(id));
          if (method === "POST" && action === "calls") {
            return send(await analysts.addPost(id, await readJson(request).catch(() => null)));
          }
        }
        return reply(response, 404, { error: "Route not found." });
      }
      if (v1 !== "v1" || resource !== "calls" || !idPattern.test(id ?? "") || extra !== undefined) {
        return reply(response, 404, { error: "Route not found." });
      }
      const row = get.get(id) as { challenge: string; published: string | null } | undefined;
      const saved: PublishedCall | null = row?.published ? JSON.parse(row.published) : null;
      if (method === "POST" && action === "confirm") {
        if (!row) return reply(response, 404, { error: "This challenge is no longer available." });
        const body = await readJson(request).catch(() => null) as { signature?: unknown } | null;
        const signature = body?.signature;
        if (typeof signature !== "string" || !signaturePattern.test(signature)) {
          return reply(response, 400, { error: "Invalid transaction signature." });
        }
        if (saved) return saved.signature === signature ? reply(response, 200, saved)
          : reply(response, 409, { error: "This call is already locked." });

        // Check the on-chain time, so a valid transaction can be recovered after a lost response.
        const record = await transaction(rpcUrl, signature);
        const challenge: Challenge = JSON.parse(row.challenge);
        if (!record) return now > challenge.expiresAt
          ? reply(response, 410, { error: "Challenge expired before confirmation." })
          : reply(response, 202, { status: "pending" });
        const call = verifyPublication(challenge, signature, record);
        if (!call) return reply(response, 422, { error: "The confirmed memo does not match this call." });
        const update = publish.run(signature, JSON.stringify(call), id);
        if (!update.changes) {
          const stored = get.get(id) as { published: string };
          const winner: PublishedCall = JSON.parse(stored.published);
          return winner.signature === signature ? reply(response, 200, winner)
            : reply(response, 409, { error: "This call is already locked." });
        }
        return reply(response, 200, call);
      }

      if (method === "GET" && saved) {
        if (action === undefined) return reply(response, 200, saved);
        if (action === "replay") {
          const rows = await market.candles(saved.market, Math.min(now, saved.endsAt));
          return reply(response, 200, replayHourlyCloses({
            startsAt: saved.startsAt, expiresAt: saved.endsAt,
            entry: { kind: "range", low: saved.terms.entryLow, high: saved.terms.entryHigh },
            targets: saved.terms.targets, stop: saved.terms.stop ?? undefined,
          }, rows, now));
        }
      }
      return reply(response, 404, { error: "Call not found." });
    } catch {
      return reply(response, 503, { error: "Could not complete the request. Try again shortly." });
    }
  });
  server.on("close", () => db.close());
  return server;
}
