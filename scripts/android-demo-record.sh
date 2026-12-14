#!/usr/bin/env bash
# Records a slow tour of Call Lock on a running emulator, one clip per scene, for the demo video.
# Usage: android-demo-record.sh <apk> <results-dir>
set -uo pipefail

apk="$1"
out="$2"
pkg=com.merradou.calllock
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

try_tap() { (tap_text "$1") || echo "skip: $1"; }
try_wait() { (wait_for "$1") || echo "missing: $1"; }
calm() { dump || true; dismiss_anr || true; }
# Taps the first node whose text or description contains this text (leaderboard rows are cut off with an ellipsis).
tap_part() {
  local point
  for _ in 1 2 3 4 5; do
    dump || true
    point=$(python3 - "$out/latest.xml" "$1" <<'PY2'
import re, sys
from xml.etree import ElementTree
for node in ElementTree.parse(sys.argv[1]).getroot().iter("node"):
    hay = ((node.get("text") or "") + " " + (node.get("content-desc") or "")).casefold()
    if sys.argv[2].casefold() in hay:
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY2
)
    # shellcheck disable=SC2086
    if [ -n "$point" ]; then adb shell input tap $point; return 0; fi
    sleep 2
  done
  echo "skip: $1"
}
top() { for _ in 1 2 3 4; do adb shell input swipe 540 600 540 1900 300; done; sleep 1; }
# A slow, short swipe so the recording reads as a person scrolling.
glide() { adb shell input swipe 540 1700 540 1000 1400; sleep 1.5; }
glide_up() { adb shell input swipe 540 1000 540 1700 1400; sleep 1.5; }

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

adb logcat -c || true
adb reverse tcp:8787 tcp:8787
adb install -r "$apk"
adb shell wm dismiss-keyguard || true
adb shell settings put system show_touches 1 || true
# Slow hosted emulators make the launcher stop responding behind the app; hide those dialogs and park the launcher.
adb shell settings put secure anr_show_background 0 || true
adb shell pm disable-user --user 0 com.google.android.apps.nexuslauncher >/dev/null 2>&1 || true
# Clean status bar: fixed clock, full battery and signal, no notification icons.
adb shell settings put global sysui_demo_allowed 1 || true
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null 2>&1 || true; }
demo enter
demo clock -e hhmm 0941
demo battery -e level 100 -e plugged false
demo network -e wifi show -e level 4 -e mobile show -e datatype none -e level 4
demo notifications -e visible false
adb shell cmd uimode night yes

# Warm up once so first-launch work is not in the clips, then clear data so the intro shows again.
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 25
adb shell am force-stop "$pkg"
adb shell pm clear "$pkg" >/dev/null

# 1. First launch intro.
rec_start 01-intro
adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
try_wait 'Skip'
sleep 4
try_tap 'Next'; sleep 4
try_tap 'Next'; sleep 4
try_tap 'Get started'
try_wait 'Leaderboard'
sleep 6
rec_stop

# 2. Leaderboard.
calm
rec_start 02-leaderboard
sleep 3
glide; glide; glide
sleep 1
top
sleep 2
rec_stop

# 3. A Telegram source: profile, rank, calls and one call with its chart.
rec_start 03-telegram-profile
tap_part 'BeforeMove'
try_wait 'Open the source profile'
sleep 6
glide; glide; glide
try_tap 'Chart and post'
sleep 5
glide; glide
sleep 3
rec_stop

# 4. An X source.
try_tap '‹ Leaderboard'; sleep 3; top
rec_start 04-x-profile
tap_part 'abojasimc'
try_wait 'Open the source profile'
sleep 6
glide; glide; glide
sleep 2
rec_stop

# 5. Lock a call: the form up to the wallet step.
rec_start 05-lock-a-call
try_tap 'Lock a call'
sleep 5
glide; glide
sleep 3
rec_stop

# 6. Settings, How it works, and switching to the light theme.
rec_start 06-settings
try_tap 'Settings'
sleep 4
try_tap 'How it works'
sleep 4
try_tap 'Next'; sleep 3
try_tap 'Next'; sleep 3
try_tap 'Get started'; sleep 3
try_tap 'Light'; sleep 4
rec_stop

# 7. Light theme.
rec_start 07-light
try_tap 'Analysts'
sleep 4
glide
sleep 2
tap_part 'BeforeMove'
try_wait 'Open the source profile'
sleep 5
glide
sleep 2
rec_stop

demo exit
adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
rm -f "$out"/*.xml
ls -la "$out"
