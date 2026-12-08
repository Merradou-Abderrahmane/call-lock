#!/usr/bin/env bash
# Installs a Call Lock QA APK on a running emulator or device and checks launch,
# Android share intake and the wallet step. Usage: android-device-smoke.sh <apk> <results-dir>
set -euo pipefail

apk="$1"
out="$2"
pkg=com.merradou.calllock
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

note() {
  echo "$1"
  echo "- $1" >> "$summary"
}

dump() {
  timeout 15 adb shell uiautomator dump /sdcard/call-lock-view.xml >/dev/null 2>&1 &&
    adb shell cat /sdcard/call-lock-view.xml > "$out/latest.xml"
}

shot() {
  adb exec-out screencap -p > "$out/$1.png"
  cp "$out/latest.xml" "$out/$1.xml" 2>/dev/null || true
}

fail() {
  adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
  adb exec-out screencap -p > "$out/failure.png" || true
  echo "$1" >&2
  echo "- FAILED: $1" >> "$summary"
  exit 1
}

wait_for() {
  local expected="$1"
  for _ in $(seq 1 20); do
    if dump && grep -Fq "$expected" "$out/latest.xml"; then return 0; fi
    sleep 2
  done
  fail "Expected UI text was not found: $expected"
}

# Scrolls until a node with this exact text is on screen, then taps its centre.
tap_text() {
  local label="$1"
  for _ in $(seq 1 6); do
    dump || true
    local point
    point=$(python3 - "$out/latest.xml" "$label" <<'PY'
import re, sys
from xml.etree import ElementTree
root = ElementTree.parse(sys.argv[1]).getroot()
for node in root.iter("node"):
    if node.get("text") == sys.argv[2] or node.get("content-desc") == sys.argv[2]:
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY
)
    if [ -n "$point" ]; then
      adb shell input tap $point
      return 0
    fi
    adb shell input swipe 540 1500 540 700 400
    sleep 1
  done
  fail "Could not find a control labelled: $label"
}

adb logcat -c || true
adb install -r "$apk"
adb shell dumpsys package "$pkg" | grep -E 'versionName|versionCode|primaryCpuAbi' > "$out/package.txt" || true
adb shell wm dismiss-keyguard || true

adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
wait_for 'Lock a spot call.'
shot 01-launch
note "Installed the APK and opened it without Metro: the Call Lock form rendered."

adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'QA fixture: So11111111111111111111111111111111111111112 Entry: 110-115 TP1: 124 SL: 99' -p $pkg" > "$out/share-intent.txt"
wait_for 'SHARED MESSAGE'
shot 02-share-intake
for value in So11111111111111111111111111111111111111112 110 115 124 99; do
  grep -Fq "text=\"$value\"" "$out/latest.xml" || {
    adb shell input swipe 540 1500 540 700 400
    wait_for "text=\"$value\""
  }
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
