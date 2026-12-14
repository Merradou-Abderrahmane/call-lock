#!/usr/bin/env bash
# Installs a Call Lock QA APK on a running emulator or device and checks launch,
# Android share intake and the wallet step. Usage: android-device-smoke.sh <apk> <results-dir>
set -euo pipefail

apk="$1"
out="$2"
pkg=com.merradou.calllock
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

adb logcat -c || true
adb install -r "$apk"
adb shell dumpsys package "$pkg" | grep -E 'versionName|versionCode|primaryCpuAbi' > "$out/package.txt" || true
adb shell wm dismiss-keyguard || true

adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
skip_intro
tap_text 'Lock a call'
wait_for 'Lock a spot call.'
shot 01-launch
note "Installed the APK and opened it without Metro: the Call Lock form rendered."

adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'QA fixture: So11111111111111111111111111111111111111112 Entry: 110-115 TP1: 124 SL: 99' -p $pkg" > "$out/share-intent.txt"
wait_for 'SHARED MESSAGE'
shot 02-share-intake
for value in So11111111111111111111111111111111111111112 110 115 124 99; do
  for _ in 1 2 3 4; do
    grep -Fq "text=\"$value\"" "$out/latest.xml" && break
    scroll_down
    dump || true
  done
  grep -Fq "text=\"$value\"" "$out/latest.xml" || fail "Shared value $value is not in the form."
done
shot 03-parsed-levels
note "Android share text filled the mint, entry 110–115, target 124 and stop 99."

tap_text 'Connect wallet'
sleep 4
dump || true
shot 04-connect-wallet
if pidof_out=$(adb shell pidof "$pkg") && [ -n "$pidof_out" ]; then
  note "Tapped Connect wallet. The app stayed running; see 04-connect-wallet.png for the wallet state shown."
else
  fail "The app stopped after tapping Connect wallet."
fi

adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
if grep -q 'FATAL EXCEPTION' "$out/runtime.log"; then
  fail "A fatal exception was logged during the smoke test."
fi
