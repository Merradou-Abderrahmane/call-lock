#!/usr/bin/env bash
# QA only: drives the local Call Lock build and Solana Mobile's fakewallet against a loopback
# solana-test-validator: share → connect → review → decline → approve → Memo → local confirmation.
# Nothing here touches devnet, mainnet or a public faucet. Results are local test evidence only.
# Expects the local QA API on 127.0.0.1:8787 (CALL_LOCK_DB) and the validator on 127.0.0.1:8899.
# Usage: android-local-validator-e2e.sh <local-qa-apk> <fakewallet-apk> <results-dir>
set -euo pipefail

apk="$1"
wallet_apk="$2"
out="$3"
pkg=com.merradou.calllock
wallet=com.solana.mobilewalletadapter.fakewallet
rpc=http://127.0.0.1:8899
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

rpc_call() {
  case "$rpc" in http://127.0.0.1:*) ;; *) echo "Refusing non-loopback RPC $rpc" >&2; exit 1 ;; esac
  curl -sS --max-time 30 -H 'content-type: application/json' -d "$1" "$rpc"
}

balance() {
  rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getBalance\",\"params\":[\"$1\",{\"commitment\":\"confirmed\"}]}" |
    python3 -c 'import json,sys; print(json.load(sys.stdin).get("result",{}).get("value",0))'
}

note "LOCAL QA ONLY: loopback solana-test-validator at $rpc, throwaway keys, local test SOL. Not devnet."

adb logcat -c || true
adb install -r "$wallet_apk"
adb install -r "$apk"
# Device loopback ports map to the runner's loopback; neither port is reachable off the runner.
adb reverse tcp:8787 tcp:8787
adb reverse tcp:8899 tcp:8899
adb shell wm dismiss-keyguard || true

adb shell monkey -p "$wallet" -c android.intent.category.LAUNCHER 1 >/dev/null
wait_for 'Generate'
tap_text 'Generate'
sleep 2
dump || true
shot 00-test-wallet
note "Generated a throwaway seed in the fakewallet test wallet."

adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
skip_intro
tap_text 'Lock a call'
wait_for 'Lock a spot call.'
wait_for 'LOCAL QA'
shot 01-local-build
note "The repacked APK launched and shows the LOCAL QA badge and notice."

adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'QA fixture: So11111111111111111111111111111111111111112 Entry: 110-115 TP1: 124 SL: 99' -p $pkg" >/dev/null
wait_for 'SHARED MESSAGE'
shot 02-share-intake
tap_text 'Connect wallet'
wait_for 'Authorize dapp'
dump || true
grep -Fqi 'localnet' "$out/latest.xml" || note "The wallet authorization screen did not name the cluster; see 03-wallet-authorize.png."
shot 03-wallet-authorize
tap_text 'Authorize'
wait_for 'Review call'
shot 04-wallet-connected
note "MWA authorization approved in fakewallet for the local cluster."

tap_text 'Review call'
wait_for 'Review the call.'
shot 05-review
note "The local QA API prepared a localnet challenge from the QA fixture market."

address=$(node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  const db = new DatabaseSync(process.env.CALL_LOCK_DB, { readOnly: true });
  const row = db.prepare("SELECT challenge FROM calls ORDER BY rowid DESC LIMIT 1").get();
  const challenge = row ? JSON.parse(row.challenge) : null;
  if (challenge && !challenge.memo.startsWith("Call Lock v1 | localnet | ")) throw new Error("Not a localnet memo");
  console.log(challenge?.wallet ?? "");
')
[ -n "$address" ] || fail "The local QA API has no challenge with a wallet address."
echo "$address" > "$out/test-wallet-address.txt"

# Local test SOL from the loopback validator's own faucet.
rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"requestAirdrop\",\"params\":[\"$address\",2000000000]}" > "$out/local-airdrop.json"
echo "Local validator airdrop returned: $(cat "$out/local-airdrop.json")"
lamports=0
for _ in $(seq 1 20); do
  lamports=$(balance "$address" || echo 0)
  [ "$lamports" -gt 0 ] && break
  sleep 1
done
[ "$lamports" -gt 0 ] || fail "The local test validator did not fund $address."
note "Funded throwaway wallet \`$address\` with $lamports local test lamports."

tap_text 'Approve in wallet'
wait_for 'Decline'
shot 06-sign-request
tap_text 'Decline'
wait_for 'Approve in wallet'
sleep 2
dump || true
shot 07-after-decline
grep -Fq 'Review the call.' "$out/latest.xml" || fail "Declining the signature left the review screen."
note "Declined the signature in the wallet; Call Lock kept the review."

tap_text 'Approve in wallet'
wait_for 'Decline'
tap_text 'Authorize'
wait_for 'Send transaction to cluster'
shot 08-send
tap_text 'Send transaction to cluster'

locked=false
for _ in $(seq 1 12); do
  sleep 5
  dump || continue
  dismiss_anr || true
  if grep -Fq 'Call locked.' "$out/latest.xml"; then locked=true; break; fi
  if grep -Fq 'text="Check confirmation"' "$out/latest.xml"; then tap_text 'Check confirmation'; fi
done
shot 09-local-receipt
if ! $locked; then
  # Diagnose a rejected publication: compare the local transaction with the stored challenge.
  pending=$(grep -o 'Local signature [1-9A-HJ-NP-Za-km-z]*' "$out/latest.xml" | head -1 | cut -d' ' -f3 || true)
  if [ -n "$pending" ]; then
    rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTransaction\",\"params\":[\"$pending\",{\"encoding\":\"jsonParsed\",\"commitment\":\"confirmed\",\"maxSupportedTransactionVersion\":0}]}" > "$out/rejected-transaction.json" || true
    CALL_LOCK_DB="$CALL_LOCK_DB" python3 - "$out/rejected-transaction.json" <<'PY' || true
import json, os, sqlite3, sys
db = sqlite3.connect(f"file:{os.environ['CALL_LOCK_DB']}?mode=ro", uri=True)
c = json.loads(db.execute("SELECT challenge FROM calls ORDER BY rowid DESC LIMIT 1").fetchone()[0])
print("challenge:", json.dumps({k: c[k] for k in ("wallet", "memo", "createdAt", "expiresAt")}))
tx = json.load(open(sys.argv[1])).get("result")
if tx is None:
    print("transaction: not found at confirmed commitment")
else:
    m = tx["transaction"]["message"]
    print("transaction:", json.dumps({
        "blockTime": tx.get("blockTime"), "slot": tx.get("slot"), "err": tx["meta"]["err"],
        "version": tx.get("version"),
        "signers": [k["pubkey"] for k in m["accountKeys"] if k.get("signer")],
        "instructions": [{"programId": ix.get("programId"), "parsed": ix.get("parsed")} for ix in m["instructions"]],
    }))
PY
  fi
  fail "Call Lock did not reach the confirmed state."
fi
grep -Fq 'Confirmed on a local test validator (QA only, not devnet)' "$out/latest.xml" ||
  fail "The local confirmation label is missing."
if grep -Fq 'Verified on Solana devnet' "$out/latest.xml"; then fail "The local build showed a devnet label."; fi

signature=$(node --input-type=module -e '
  import { DatabaseSync } from "node:sqlite";
  const db = new DatabaseSync(process.env.CALL_LOCK_DB, { readOnly: true });
  console.log(db.prepare("SELECT signature FROM calls WHERE published IS NOT NULL").get()?.signature ?? "");
')
[ -n "$signature" ] || fail "The local QA API has no published call."
echo "$signature" > "$out/local-signature.txt"

# Independent check against the local validator: success, signer and the exact localnet memo.
rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTransaction\",\"params\":[\"$signature\",{\"encoding\":\"jsonParsed\",\"commitment\":\"confirmed\",\"maxSupportedTransactionVersion\":0}]}" > "$out/local-transaction.json"
CALL_LOCK_DB="$CALL_LOCK_DB" python3 - "$out/local-transaction.json" "$address" "$out/local-proof.json" <<'PY'
import json, os, sqlite3, sys
tx = json.load(open(sys.argv[1]))["result"]
assert tx is not None, "transaction not found on the local validator"
db = sqlite3.connect(f"file:{os.environ['CALL_LOCK_DB']}?mode=ro", uri=True)
challenge = json.loads(db.execute("SELECT challenge FROM calls WHERE published IS NOT NULL").fetchone()[0])
message = tx["transaction"]["message"]
programs = {"MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH"}
memos = [ix.get("parsed") for ix in message["instructions"] if ix.get("programId") in programs]
signers = [k["pubkey"] for k in message["accountKeys"] if k.get("signer")]
assert tx["meta"]["err"] is None, tx["meta"]["err"]
assert sys.argv[2] in signers, signers
assert memos == [challenge["memo"]], memos
assert challenge["memo"].startswith("Call Lock v1 | localnet | ")
proof = {
    "scope": "LOCAL QA ONLY - loopback solana-test-validator, not devnet",
    "signature": tx["transaction"]["signatures"][0],
    "slot": tx["slot"],
    "blockTime": tx["blockTime"],
    "signer": sys.argv[2],
    "memo": challenge["memo"],
    "instructions": len(message["instructions"]),
    "memoProgram": message["instructions"][0].get("programId"),
}
json.dump(proof, open(sys.argv[3], "w"), indent=2)
print(json.dumps(proof, indent=2))
PY
note "Local validator confirmed signature \`$signature\` with the exact localnet memo, signed by the wallet (see local-proof.json)."

adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
if grep -q 'FATAL EXCEPTION' "$out/runtime.log"; then
  fail "A fatal exception was logged during the local test."
fi
