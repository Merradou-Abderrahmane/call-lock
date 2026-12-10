import { createCallServer } from "./index.ts";

// Entry for hosted deployments (Hostinger Node.js apps and similar).
// PORT can be a TCP port or, behind some process managers, a socket path.
const server = createCallServer({
  coinGeckoKey: process.env.COINGECKO_API_KEY,
  rpcUrl: process.env.SOLANA_DEVNET_RPC_URL,
  databasePath: process.env.CALL_LOCK_DB ?? "call-lock.sqlite",
});
const port = process.env.PORT ?? "8787";
const onListen = () => console.log("Call Lock API listening", server.address());
if (/^\d+$/.test(port)) server.listen(Number(port), process.env.HOST ?? "127.0.0.1", onListen);
else server.listen(port, onListen);
