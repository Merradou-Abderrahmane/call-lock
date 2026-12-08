// QA only: runs the Call Lock API against a loopback Solana test validator.
// Market data is a labelled fixture so no CoinGecko key or request is involved; challenges and
// confirmations use the real server code with the "localnet" cluster.
import { createCallServer } from "../server/index.ts";

const rpcUrl = process.env.LOCAL_SOLANA_RPC_URL ?? "http://127.0.0.1:8899";
const databasePath = process.env.CALL_LOCK_DB;
if (!databasePath) throw new Error("Set CALL_LOCK_DB to a throwaway database path.");

const fixture = {
  mint: "So11111111111111111111111111111111111111112",
  pool: "11111111111111111111111111111111",
  name: "QA fixture market (no CoinGecko data)",
  side: "base" as const,
};

const server = createCallServer({
  cluster: "localnet",
  rpcUrl,
  databasePath,
  market: {
    resolve: async (mint: string) => (mint === fixture.mint ? fixture : null),
    candles: async () => [],
  },
});

server.listen(Number(process.env.PORT ?? 8787), "127.0.0.1", () => {
  console.log("Call Lock local QA API listening", server.address(), "using", rpcUrl);
});
