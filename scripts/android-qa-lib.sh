# Shared adb helpers for the Call Lock Android QA scripts. Source after setting out and summary.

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

# Prints the visible text, hints and descriptions of the last screen dump, one per line.
screen_text() {
  python3 - "$out/latest.xml" <<'PY' || true
import sys
from xml.etree import ElementTree
for node in ElementTree.parse(sys.argv[1]).getroot().iter("node"):
    parts = [f"{key}={node.get(key)!r}" for key in ("text", "hint", "content-desc") if node.get(key)]
    if parts:
        print(node.get("class", "").rsplit(".", 1)[-1], " ".join(parts), node.get("bounds"))
PY
}

fail() {
  adb logcat -d -s AndroidRuntime ReactNativeJS ReactNative > "$out/runtime.log" || true
  adb exec-out screencap -p > "$out/failure.png" || true
  {
    echo "--- Last screen dump ---"
    screen_text
    echo "--- Recent React Native log ---"
    tail -n 40 "$out/runtime.log"
  } >&2
  echo "$1" >&2
  echo "- FAILED: $1" >> "$summary"
  exit 1
}

# Taps Wait on a system "isn't responding" dialog, which slow hosted emulators sometimes show.
dismiss_anr() {
  if grep -Fq "isn't responding" "$out/latest.xml" 2>/dev/null || grep -Fq "isn&apos;t responding" "$out/latest.xml" 2>/dev/null; then
    echo "Dismissing a system not-responding dialog."
    local point
    point=$(python3 - "$out/latest.xml" <<'PY'
import re, sys
from xml.etree import ElementTree
for node in ElementTree.parse(sys.argv[1]).getroot().iter("node"):
    if (node.get("text") or "").casefold() == "wait":
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY
)
    # shellcheck disable=SC2086
    [ -n "$point" ] && adb shell input tap $point
    sleep 2
    return 0
  fi
  return 1
}

wait_for() {
  local expected="$1"
  for _ in $(seq 1 20); do
    if dump && grep -Fqi "$expected" "$out/latest.xml"; then return 0; fi
    dismiss_anr || true
    sleep 2
  done
  fail "Expected UI text was not found: $expected"
}

# Scrolls the content up by about half a screen, whatever the display size.
scroll_down() {
  local size w h
  size=$(adb shell wm size | grep -oE '[0-9]+x[0-9]+' | tail -1)
  w=${size%x*}
  h=${size#*x}
  adb shell input swipe $((w / 2)) $((h * 3 / 4)) $((w / 2)) $((h / 4)) 400
  sleep 1
}

# Scrolls until a node with this text (ignoring case, as Material buttons upper-case labels) is on screen, then taps its centre.
tap_text() {
  local label="$1"
  for _ in $(seq 1 6); do
    dump || true
    dismiss_anr && dump || true
    local point
    point=$(python3 - "$out/latest.xml" "$label" <<'PY'
import re, sys
from xml.etree import ElementTree
root = ElementTree.parse(sys.argv[1]).getroot()
for node in root.iter("node"):
    wanted = sys.argv[2].casefold()
    if (node.get("text") or "").casefold() == wanted or (node.get("content-desc") or "").casefold() == wanted:
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
        print((x1 + x2) // 2, (y1 + y2) // 2)
        break
PY
)
    if [ -n "$point" ]; then
      # shellcheck disable=SC2086
      adb shell input tap $point
      return 0
    fi
    scroll_down
  done
  fail "Could not find a control labelled: $label"
}


# The app opens with a one-time intro on a fresh install; skip it so the tests reach the tabs.
skip_intro() {
  for _ in $(seq 1 15); do
    if dump && grep -Fq 'text="Skip"' "$out/latest.xml"; then
      tap_text 'Skip'
      sleep 2
      return 0
    fi
    if grep -Fqi 'Lock a spot call.' "$out/latest.xml" 2>/dev/null; then return 0; fi
    sleep 2
  done
}
