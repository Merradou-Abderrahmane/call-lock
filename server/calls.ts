import { createHash, randomUUID } from "node:crypto";
import { addressPattern, type Market } from "./market.ts";

export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
// @solana-program/memo 0.15 builds memos with the v4 program; both v3 and v4 check signers.
export const MEMO_PROGRAM_V4 = "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH";
const MEMO_PROGRAMS = new Set([MEMO_PROGRAM, MEMO_PROGRAM_V4]);
export const signaturePattern = /^[1-9A-HJ-NP-Za-km-z]{80,88}$/;

export type Terms = {
  mint: string;
  entryLow: number;
  entryHigh: number;
  targets: number[];
  stop: number | null;
  hours: number;
};

export type Challenge = {
  id: string;
  memo: string;
  wallet: string;
  terms: Terms;
  market: Market;
  createdAt: number;
  expiresAt: number;
};

// Devnet is the only published network. Localnet exists for QA against a loopback test validator.
export type Cluster = "devnet" | "localnet";

export type PublishedCall = Challenge & { signature: string; startsAt: number; endsAt: number };

export type DevnetTransaction = {
  blockTime: number | null;
  meta: { err: unknown } | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: { pubkey: string; signer: boolean }[];
      instructions: { programId: string; parsed?: unknown }[];
    };
  };
};

export function parseTerms(body: unknown): { terms: Terms; wallet: string } | null {
  if (!body || typeof body !== "object") return null;
  const { mint, entryLow, entryHigh, targets, stop, hours, wallet } = body as Partial<Terms> & { wallet?: unknown };
  const price = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
  if (typeof mint !== "string" || !addressPattern.test(mint) ||
    typeof wallet !== "string" || !addressPattern.test(wallet) ||
    !price(entryLow) || !price(entryHigh) || entryLow > entryHigh ||
    !Array.isArray(targets) || targets.length < 1 || targets.length > 3 ||
    targets.some((target, index) => !price(target) || target <= (index ? targets[index - 1] : entryHigh)) ||
    !(stop === null || (price(stop) && stop < entryLow)) ||
    typeof hours !== "number" || ![24, 72, 168].includes(hours)) return null;
  return { terms: { mint, entryLow, entryHigh, targets, stop, hours }, wallet };
}

export function createChallenge(
  terms: Terms, wallet: string, market: Market, now: number, cluster: Cluster = "devnet",
): Challenge {
  const id = randomUUID();
  const expiresAt = now + 10 * 60_000;
  const payload = JSON.stringify({ schema: "call-lock/v1", cluster: `solana:${cluster}`, id,
    wallet, mint: terms.mint, pool: market.pool, side: market.side, currency: "usd",
    entryLow: terms.entryLow, entryHigh: terms.entryHigh, targets: terms.targets,
    stop: terms.stop, hours: terms.hours, expiresAt });
  const digest = createHash("sha256").update(payload).digest("hex");
  return { id, wallet, terms, market, createdAt: now, expiresAt, memo: `Call Lock v1 | ${cluster} | ${id} | ${digest}` };
}

export function verifyPublication(
  challenge: Challenge,
  signature: string,
  record: DevnetTransaction,
): PublishedCall | null {
  if (!Number.isSafeInteger(record.blockTime)) return null;
  const startsAt = record.blockTime! * 1000;
  const { signatures, message } = record.transaction;
  if (startsAt < Math.floor(challenge.createdAt / 1000) * 1000 || startsAt > challenge.expiresAt ||
    !record.meta || record.meta.err !== null || signatures[0] !== signature ||
    !message.accountKeys.some(key => key.signer && key.pubkey === challenge.wallet) ||
    message.instructions.length !== 1 ||
    !message.instructions.some(ix => MEMO_PROGRAMS.has(ix.programId) && ix.parsed === challenge.memo)) return null;
  return { ...challenge, signature, startsAt, endsAt: startsAt + challenge.terms.hours * 3_600_000 };
}

export async function readDevnetTransaction(url: string, signature: string) {
  const response = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction",
      params: [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }] }),
    signal: AbortSignal.timeout(8000),
  });
  const payload = await response.json() as { result?: DevnetTransaction | null; error?: unknown };
  if (!response.ok || payload.error || payload.result === undefined) throw new Error("Solana RPC is temporarily unavailable.");
  return payload.result;
}
