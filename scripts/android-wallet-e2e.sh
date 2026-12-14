#!/usr/bin/env bash
# Drives Call Lock with Solana Mobile's fakewallet test wallet on an emulator:
# share → connect → review → decline → approve → devnet Memo → backend verification → replay.
# Expects the Call Lock API on the host at 127.0.0.1:8787 with CALL_LOCK_DB pointing at its database.
# Usage: android-wallet-e2e.sh <call-lock-apk> <fakewallet-apk> <results-dir>
set -euo pipefail

apk="$1"
wallet_apk="$2"
out="$3"
pkg=com.merradou.calllock
wallet=com.solana.mobilewalletadapter.fakewallet
rpc="${SOLANA_DEVNET_RPC_URL:-https://api.devnet.solana.com}"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

rpc_call() {
  curl -sS --max-time 30 -H 'content-type: application/json' -d "$1" "$rpc"
}

balance() {
  rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getBalance\",\"params\":[\"$1\",{\"commitment\":\"confirmed\"}]}" |
    python3 -c 'import json,sys; print(json.load(sys.stdin).get("result",{}).get("value",0))'
}

adb logcat -c || true
adb install -r "$wallet_apk"
adb install -r "$apk"
adb reverse tcp:8787 tcp:8787
adb shell wm dismiss-keyguard || true

# Give the test wallet a fresh throwaway seed so the same devnet key signs from connect to submit
# (its default mode creates a new key per connection).
adb shell monkey -p "$wallet" -c android.intent.category.LAUNCHER 1 >/dev/null
wait_for 'Generate'
tap_text 'Generate'
sleep 2
dump || true
shot 00-test-wallet
note "Generated a throwaway seed in the fakewallet test wallet."

# Share the fixture into Call Lock and connect.
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
skip_intro
tap_text 'Lock a call'
wait_for 'Lock a spot call.'
adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'QA fixture: So11111111111111111111111111111111111111112 Entry: 110-115 TP1: 124 SL: 99' -p $pkg" >/dev/null
wait_for 'SHARED MESSAGE'
shot 01-share-intake
tap_text 'Connect wallet'
wait_for 'Authorize dapp'
shot 02-wallet-authorize
tap_text 'Authorize'
wait_for 'Review call'
shot 03-wallet-connected
note "MWA authorization approved in the test wallet; Call Lock shows the connected state."

# Prepare the challenge through the backend (live CoinGecko pool lookup) and review it.
tap_text 'Review call'
wait_for 'Review the call.'
shot 04-review
note "Backend prepared the challenge; the review screen shows the pool and levels."

# The backend challenge records the wallet that connected; fund exactly that account.
address=$(node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  const db = new DatabaseSync(process.env.CALL_LOCK_DB, { readOnly: true });
  const row = db.prepare("SELECT challenge FROM calls ORDER BY rowid DESC LIMIT 1").get();
  console.log(row ? JSON.parse(row.challenge).wallet : "");
')
[ -n "$address" ] || fail "The backend has no challenge with a wallet address."
echo "$address" > "$out/test-wallet-address.txt"
note "Connected test wallet: \`$address\`."

# Fund the fresh throwaway account once from solana.com's documented devnet faucet for new wallets
# (developers/docs/quickstart/check-balance). It sends 0.02 SOL to an address with no SOL and no
# history. No RPC requestAirdrop and no retries; a refusal is reported with its status and reason.
genesis=$(rpc_call '{"jsonrpc":"2.0","id":1,"method":"getGenesisHash"}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"])')
[ "$genesis" = EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG ] || fail "$rpc is not Solana devnet (genesis $genesis)."
before=$(balance "$address")
echo "Devnet balance of $address before funding: $before lamports (RPC $rpc)"
[ "$before" -eq 0 ] || fail "The throwaway wallet is not new: it already holds $before lamports."
status=$(curl -sS --max-time 90 -o "$out/faucet-response.json" -w '%{http_code}' \
  --data-urlencode "address=$address" https://solana.com/api/devnet-airdrop || echo "request-failed")
echo "solana.com devnet faucet answered HTTP $status: $(head -c 400 "$out/faucet-response.json" 2>/dev/null)"
funding=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("signature",""))' "$out/faucet-response.json" 2>/dev/null || true)
[ -n "$funding" ] || fail "solana.com's devnet faucet did not fund the test wallet (HTTP $status, see faucet-response.json). Signing was not attempted."
echo "$funding" > "$out/faucet-signature.txt"
lamports=0
for _ in $(seq 1 30); do
  lamports=$(balance "$address" || echo 0)
  [ "$lamports" -gt 0 ] && break
  sleep 2
done
[ "$lamports" -gt 0 ] || fail "The faucet answered $funding, but api.devnet.solana.com shows no balance for $address."
note "Funded throwaway wallet \`$address\` with $lamports devnet lamports from solana.com's faucet ([\`$funding\`](https://explorer.solana.com/tx/$funding?cluster=devnet)); balance checked on $rpc."

# Reject once, then approve and submit.
tap_text 'Approve in wallet'
wait_for 'Decline'
shot 05-sign-request
tap_text 'Decline'
wait_for 'Approve in wallet'
sleep 2
dump
shot 06-after-decline
grep -q 'text="Review the call."' "$out/latest.xml" || fail "Declining the signature left the review screen."
note "Declined the signature in the wallet; Call Lock kept the review and showed the wallet error."

tap_text 'Approve in wallet'
wait_for 'Decline'
tap_text 'Authorize'
wait_for 'Send transaction to cluster'
shot 07-send
tap_text 'Send transaction to cluster'

locked=false
for _ in $(seq 1 12); do
  sleep 5
  dump || continue
  if grep -Fq 'Call locked.' "$out/latest.xml"; then locked=true; break; fi
  if grep -Fq 'text="Check confirmation"' "$out/latest.xml"; then tap_text 'Check confirmation'; fi
done
shot 08-result
$locked || fail "Call Lock did not reach the verified state."
grep -Fq 'Verified on Solana devnet' "$out/latest.xml" || fail "The verified badge is missing."

signature=$(node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  const db = new DatabaseSync(process.env.CALL_LOCK_DB, { readOnly: true });
  const row = db.prepare("SELECT signature FROM calls WHERE published IS NOT NULL").get();
  console.log(row?.signature ?? "");
')
[ -n "$signature" ] || fail "The backend has no published call."
echo "$signature" > "$out/devnet-signature.txt"

# Independent devnet check: success, the wallet as signer and the exact Call Lock memo.
rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTransaction\",\"params\":[\"$signature\",{\"encoding\":\"jsonParsed\",\"commitment\":\"confirmed\",\"maxSupportedTransactionVersion\":0}]}" > "$out/devnet-transaction.json"
CALL_LOCK_DB="$CALL_LOCK_DB" python3 - "$out/devnet-transaction.json" "$address" "$out/devnet-proof.json" <<'PY2'
import json, os, sqlite3, sys
tx = json.load(open(sys.argv[1]))["result"]
assert tx is not None, "transaction not found on devnet"
db = sqlite3.connect(f"file:{os.environ['CALL_LOCK_DB']}?mode=ro", uri=True)
row = db.execute("SELECT challenge, published FROM calls WHERE published IS NOT NULL").fetchone()
challenge, published = json.loads(row[0]), json.loads(row[1])
message = tx["transaction"]["message"]
programs = {"MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH"}
memos = [ix.get("parsed") for ix in message["instructions"] if ix.get("programId") in programs]
signers = [k["pubkey"] for k in message["accountKeys"] if k.get("signer")]
assert tx["meta"]["err"] is None, tx["meta"]["err"]
assert sys.argv[2] in signers, signers
assert memos == [challenge["memo"]], memos
assert challenge["memo"].startswith("Call Lock v1 | devnet | ")
assert published["signature"] == tx["transaction"]["signatures"][0]
proof = {
    "scope": "Solana devnet test wallet (fakewallet throwaway key), not mainnet",
    "signature": tx["transaction"]["signatures"][0],
    "slot": tx["slot"],
    "blockTime": tx["blockTime"],
    "signer": sys.argv[2],
    "memo": challenge["memo"],
    "memoProgram": message["instructions"][0].get("programId"),
    "instructions": len(message["instructions"]),
    "fee": tx["meta"]["fee"],
    "market": challenge["market"],
    "backendStartsAt": published["startsAt"],
}
json.dump(proof, open(sys.argv[3], "w"), indent=2)
print(json.dumps(proof, indent=2))
PY2
note "Backend verified the confirmed devnet Memo: [\`$signature\`](https://explorer.solana.com/tx/$signature?cluster=devnet)."

tap_text 'Load replay'
sleep 8
dump || true
shot 09-replay
note "Requested the market replay; see 09-replay.png for the state returned."

adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
if grep -q 'FATAL EXCEPTION' "$out/runtime.log"; then
  fail "A fatal exception was logged during the wallet test."
fi
