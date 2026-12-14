#!/usr/bin/env bash
# Opens each Call Lock screen on a running emulator and saves a screenshot of it.
# Usage: android-screenshots.sh <apk> <results-dir>
set -uo pipefail

apk="$1"
out="$2"
pkg=com.merradou.calllock
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

# shellcheck source=android-qa-lib.sh
source "$(dirname "$0")/android-qa-lib.sh"

# Soft versions: a missing control skips that screen instead of ending the run.
try_tap() { (tap_text "$1") || echo "skip: $1"; }
try_wait() { (wait_for "$1") || echo "missing: $1"; }
to_leaderboard() { try_tap '‹ Leaderboard'; sleep 3; }
top() { for _ in 1 2 3 4; do adb shell input swipe 540 600 540 1900 300; done; sleep 1; }

calm() {
  dump || true
  dismiss_anr || true
}

launch() {
  adb shell am force-stop "$pkg"
  adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
  try_wait 'Leaderboard'
  sleep 8
}

tour() {
  local mode="$1"
  launch
  calm; shot "$mode-01-leaderboard"
  scroll_down; sleep 2; calm; shot "$mode-02-leaderboard-rows"
  top
  try_tap 't.me/BeforeMoveChart'
  try_wait 'Open the source profile'
  sleep 8
  calm; shot "$mode-03-profile"
  scroll_down; scroll_down; sleep 3; calm; shot "$mode-04-profile-calls"
  try_tap 'Chart and post'
  sleep 3
  calm; shot "$mode-05-call-open"
  scroll_down; sleep 2; calm; shot "$mode-06-call-chart"
  to_leaderboard
  top
  try_tap '@abojasimc'
  try_wait 'Open the source profile'
  sleep 8
  calm; shot "$mode-07-x-profile"
  scroll_down; scroll_down; sleep 3; calm; shot "$mode-08-x-calls"
  try_tap 'Lock a call'
  sleep 4
  calm; shot "$mode-09-lock-a-call"
  scroll_down; sleep 2; calm; shot "$mode-10-lock-form"
  try_tap 'Settings'
  sleep 3
  calm; shot "$mode-11-settings"
  try_tap 'How it works'
  sleep 3
  calm; shot "$mode-12-how-it-works"
  try_tap 'Skip'
}

adb logcat -c || true
adb reverse tcp:8787 tcp:8787
adb install -r "$apk"
adb shell wm dismiss-keyguard || true

intro() {
  adb shell am force-stop "$pkg"
  adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null
  try_wait 'Skip'
  sleep 3
  calm; shot "dark-00-intro-1"
  try_tap 'Next'; sleep 2; calm; shot "dark-00-intro-2"
  try_tap 'Next'; sleep 2; calm; shot "dark-00-intro-3"
  try_tap 'Get started'; sleep 2
}

adb shell cmd uimode night yes
intro
tour dark
adb shell cmd uimode night no
tour light

adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
rm -f "$out"/*.xml
ls -1 "$out"
