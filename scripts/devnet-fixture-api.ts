// QA fallback only: runs the Call Lock API on Solana devnet with a labelled fixture market when the
// CoinGecko key is not available to a CI run. Challenges and confirmations use the real server code
// and the devnet RPC; only market resolution and candles are fixtures, so replay has no market data.
import { createCallServer } from "../server/index.ts";

const databasePath = process.env.CALL_LOCK_DB;
if (!databasePath) throw new Error("Set CALL_LOCK_DB to a throwaway database path.");

const fixture = {
  mint: "So11111111111111111111111111111111111111112",
  pool: "11111111111111111111111111111111",
  name: "QA fixture market (no CoinGecko data)",
  side: "base" as const,
};

const server = createCallServer({
  cluster: "devnet",
  rpcUrl: "https://api.devnet.solana.com",
  databasePath,
  market: {
    resolve: async (mint: string) => (mint === fixture.mint ? fixture : null),
    candles: async () => [],
  },
});

server.listen(8787, "127.0.0.1", () => {
  console.log("Call Lock devnet API with a QA FIXTURE market listening", server.address());
});
