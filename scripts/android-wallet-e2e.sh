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

# Exercise wallet cancellation before any on-chain funding is needed.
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

if [ "${CALL_LOCK_WALLET_QA_PHASE:-full}" = "approval" ]; then
  note "Wallet handoff and cancellation passed. Devnet submission and replay were not run."
  exit 0
fi

# Fund the throwaway account. Devnet faucets are rate-limited, so report clearly when this fails.
lamports=0
for amount in 1000000000 500000000 200000000; do
  rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"requestAirdrop\",\"params\":[\"$address\",$amount]}" > "$out/airdrop.json" || true
  echo "Airdrop request for $amount lamports returned: $(head -c 400 "$out/airdrop.json")"
  faucet_code=$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("error", {}).get("code", ""))' < "$out/airdrop.json" 2>/dev/null || true)
  if [ "$faucet_code" = "410" ]; then
    fail "The RPC faucet is closed. Wallet handoff and cancellation passed; devnet submission needs a funded test wallet."
  fi
  for _ in $(seq 1 15); do
    lamports=$(balance "$address" || echo 0)
    [ "$lamports" -gt 0 ] && break 2
    sleep 2
  done
done
if [ "$lamports" -le 0 ]; then
  fail "Devnet airdrop to the test wallet failed (see airdrop.json). Signing was not attempted."
fi
note "Funded the test wallet from the devnet faucet: $lamports lamports."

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
