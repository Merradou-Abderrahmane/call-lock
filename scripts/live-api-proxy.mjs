// Forwards http://127.0.0.1:8787 to the live Call Lock API, so a loopback QA build shows live data.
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
    res.writeHead(upstream.status, { "content-type": upstream.headers.get("content-type") ?? "application/json" });
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    console.error(new Date().toISOString(), req.url, error, error?.cause);
    res.writeHead(502).end(String(error));
  }
}).listen(8787, "127.0.0.1", () => console.log("proxy on 8787 ->", target));
