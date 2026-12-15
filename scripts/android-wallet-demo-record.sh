#!/usr/bin/env bash
# Records the wallet part of the Call Lock demo with Solana Mobile's fakewallet test wallet:
# share a call → connect → authorize → review → approve → sign → devnet Memo → verified.
# Expects scripts/live-api-proxy.mjs on 127.0.0.1:8787 with CHALLENGE_LOG set.
# Usage: android-wallet-demo-record.sh <call-lock-apk> <fakewallet-apk> <results-dir>
set -uo pipefail

apk="$1"
wallet_apk="$2"
out="$3"
pkg=com.merradou.calllock
wallet=com.solana.mobilewalletadapter.fakewallet
rpc=https://api.devnet.solana.com
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

calm() { dump || true; dismiss_anr || true; }
glide() { adb shell input swipe 540 1700 540 1000 1400; sleep 1.5; }

rec_start() {
  scene="$1"
  adb shell rm -f "/sdcard/$scene.mp4"
  adb shell screenrecord --bit-rate 5000000 --size 720x1600 --time-limit 170 "/sdcard/$scene.mp4" &
  rec_pid=$!
  sleep 1.5
}

rec_stop() {
  sleep 1.5
  adb shell pkill -INT screenrecord || true
  wait "$rec_pid" 2>/dev/null || true
  sleep 2
  adb pull "/sdcard/$scene.mp4" "$out/$scene.mp4" >/dev/null 2>&1 || echo "no clip for $scene"
  calm; shot "$scene-end"
}

rpc_call() { curl -sS --max-time 30 -H 'content-type: application/json' -d "$1" "$rpc"; }
balance() {
  rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getBalance\",\"params\":[\"$1\",{\"commitment\":\"confirmed\"}]}" |
    python3 -c 'import json,sys; print(json.load(sys.stdin).get("result",{}).get("value",0))' 2>/dev/null || echo 0
}

adb logcat -c || true
adb install -r "$wallet_apk"
adb install -r "$apk"
adb reverse tcp:8787 tcp:8787
adb shell wm dismiss-keyguard || true
adb shell settings put system show_touches 1 || true
adb shell settings put secure anr_show_background 0 || true
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher >/dev/null 2>&1 || true
adb shell settings put global sysui_demo_allowed 1 || true
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null 2>&1 || true; }
demo enter
demo clock -e hhmm 0941
demo battery -e level 100 -e plugged false
demo network -e wifi show -e level 4 -e mobile show -e datatype none -e level 4
demo notifications -e visible false
adb shell cmd uimode night yes

# A fresh throwaway seed in the test wallet, so the same devnet key signs from connect to submit.
adb shell monkey -p "$wallet" -c android.intent.category.LAUNCHER 1 >/dev/null
wait_for 'Generate'
tap_text 'Generate'
sleep 2

# Warm up Call Lock and get past the first-launch intro outside the clips.
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 20
skip_intro
sleep 3

# Clip 1: a shared call fills the form, the wallet connects, the backend prepares the review.
rec_start 08-wallet-connect
adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'SOL long. So11111111111111111111111111111111111111112 Entry: 54-56 TP1: 62 TP2: 68 SL: 51' -p $pkg" >/dev/null
wait_for 'SHARED MESSAGE'
sleep 4
glide
sleep 1
tap_text 'Connect wallet'
wait_for 'Authorize dapp'
sleep 3
tap_text 'Authorize'
wait_for 'Review call'
sleep 3
tap_text 'Review call'
wait_for 'Review the call.'
sleep 4
glide
sleep 2
rec_stop

# Fund the throwaway devnet wallet the backend saw.
address=$(tail -1 "${CHALLENGE_LOG:?}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["wallet"])' 2>/dev/null || true)
echo "Test wallet: ${address:-unknown}" | tee "$out/test-wallet-address.txt"
funded=false
if [ -n "$address" ]; then
  status=$(curl -sS --max-time 90 -o "$out/faucet-response.json" -w '%{http_code}' \
    --data-urlencode "address=$address" https://solana.com/api/devnet-airdrop || echo request-failed)
  echo "solana.com faucet: HTTP $status $(head -c 300 "$out/faucet-response.json" 2>/dev/null)"
  for amount in 500000000 100000000; do
    [ "$(balance "$address")" -gt 0 ] && break
    rpc_call "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"requestAirdrop\",\"params\":[\"$address\",$amount]}" | tee -a "$out/airdrop.json"; echo
    sleep 5
  done
  for _ in $(seq 1 30); do
    [ "$(balance "$address")" -gt 0 ] && { funded=true; break; }
    sleep 2
  done
fi
note "Test wallet $address funded on devnet: $funded"

# Clip 2: approve, sign in the wallet and (when funded) send, confirm and verify.
rec_start 09-wallet-sign
sleep 2
tap_text 'Approve in wallet'
wait_for 'Decline'
sleep 4
tap_text 'Authorize'
wait_for 'Send transaction to cluster'
sleep 3
if $funded; then
  tap_text 'Send transaction to cluster'
  locked=false
  for _ in $(seq 1 15); do
    sleep 4
    dump || continue
    if grep -Fq 'Call locked.' "$out/latest.xml"; then locked=true; break; fi
    if grep -Fq 'text="Check confirmation"' "$out/latest.xml"; then tap_text 'Check confirmation'; fi
  done
  note "Reached the locked state: $locked"
  sleep 5
  glide
  sleep 3
  (tap_text 'Load replay') || true
  sleep 8
fi
rec_stop

adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
