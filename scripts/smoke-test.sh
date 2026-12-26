#!/usr/bin/env bash
# Installs BoloBill.apk on the running emulator, opens it and checks the first screens.
set -uo pipefail
adb="$ANDROID_HOME/platform-tools/adb"

finish() {
  local code=$?
  "$adb" exec-out screencap -p > screen-last.png
  "$adb" logcat -d > logcat.txt
  echo "--- App messages ---"
  grep -E "Capacitor|chromium|FATAL|AndroidRuntime" logcat.txt | tail -40
  exit "$code"
}
trap finish EXIT

read_screen() {
  "$adb" shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  "$adb" shell cat /sdcard/ui.xml 2> /dev/null
}

# Waits until an element whose text or label contains $1 is on screen; prints its bounds
wait_for() {
  local found
  for _ in $(seq 1 12); do
    found=$(read_screen | tr '>' '\n' | grep -E "(text|content-desc)=\"[^\"]*$1" | head -1)
    if [ -n "$found" ]; then
      echo "$found" | grep -o 'bounds="[^"]*"' | tr -c '0-9\n' ' '
      return 0
    fi
    sleep 5
  done
  echo "Not on screen: $1" >&2
  return 1
}

tap() {
  local bounds
  bounds=$(wait_for "$1") || return 1
  # shellcheck disable=SC2086
  set -- $bounds
  "$adb" shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
  sleep 3
}

"$adb" install -r BoloBill.apk || exit 1
"$adb" logcat -c
"$adb" shell am start -W -n pk.bolobill.app/.MainActivity || exit 1

wait_for "English" || exit 1
"$adb" exec-out screencap -p > screen-1-setup.png
tap "English" || exit 1
"$adb" shell input swipe 540 1700 540 500 300
sleep 2
tap "Skip" || exit 1
wait_for "Manual bill" || exit 1
"$adb" exec-out screencap -p > screen-2-bill.png

"$adb" logcat -d | grep -q "FATAL EXCEPTION" && exit 1
echo "The app opened and reached the billing screen."
