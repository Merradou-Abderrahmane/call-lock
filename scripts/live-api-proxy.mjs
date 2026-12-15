// Forwards http://127.0.0.1:8787 to the live Call Lock API, so a loopback QA build shows live data.
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
const target = process.env.LIVE_API ?? "https://calllock.merradou.com";
createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  try {
    const upstream = await fetch(target + req.url, {
      method: req.method,
      headers: { "content-type": req.headers["content-type"] ?? "application/json" },
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
    });
    const body = Buffer.from(await upstream.arrayBuffer());
    // For the wallet demo: keep the challenge the live API returned, so the recorder knows which test wallet to fund.
    if (process.env.CHALLENGE_LOG && req.method === "POST" && req.url === "/v1/challenges" && upstream.ok) {
      appendFileSync(process.env.CHALLENGE_LOG, body.toString() + "\n");
    }
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" });
    res.end(body);
  } catch (error) {
    console.error(new Date().toISOString(), req.url, error, error?.cause);
    res.writeHead(502).end(String(error));
  }
}).listen(8787, "127.0.0.1", () => console.log("proxy on 8787 ->", target));
