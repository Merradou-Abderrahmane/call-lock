import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { createCallServer } from "./index.ts";

// A hosted redeploy replaces the app folder, so the database can live in the home folder:
// CALL_LOCK_DB=~/call-lock-data/call-lock.sqlite keeps followed analysts across deploys.
const configured = process.env.CALL_LOCK_DB ?? "call-lock.sqlite";
const databasePath = configured.startsWith("~/") ? join(homedir(), configured.slice(2)) : configured;
mkdirSync(dirname(databasePath), { recursive: true });

// Entry for hosted deployments (Hostinger Node.js apps and similar).
// PORT can be a TCP port or, behind some process managers, a socket path.
const server = createCallServer({
  coinGeckoKey: process.env.COINGECKO_API_KEY,
  rpcUrl: process.env.SOLANA_DEVNET_RPC_URL,
  databasePath,
});
const port = process.env.PORT ?? "8787";
const onListen = () => console.log("Call Lock API listening", server.address());
if (/^\d+$/.test(port)) server.listen(Number(port), process.env.HOST ?? "127.0.0.1", onListen);
else server.listen(port, onListen);
