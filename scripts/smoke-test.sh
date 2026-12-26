#!/usr/bin/env bash
# Installs BoloBill.apk on the running emulator, opens it and checks the first screen.
set -euo pipefail
adb="$ANDROID_HOME/platform-tools/adb"

"$adb" install -r BoloBill.apk
"$adb" logcat -c
"$adb" shell am start -W -n pk.bolobill.app/.MainActivity
sleep 20
"$adb" exec-out screencap -p > screen-1-setup.png

read_screen() {
  "$adb" shell uiautomator dump /sdcard/ui.xml > /dev/null
  "$adb" shell cat /sdcard/ui.xml
}

# Taps the middle of the first element whose text contains $1
tap_text() {
  local bounds
  bounds=$(read_screen | grep -o "text=\"[^\"]*$1[^\"]*\"[^>]*bounds=\"[^\"]*\"" | head -1 | grep -o '\[[0-9,]*\]\[[0-9,]*\]' | tr -c '0-9\n' ' ')
  [ -n "$bounds" ] || { echo "Not on screen: $1"; return 1; }
  # shellcheck disable=SC2086
  set -- $bounds
  "$adb" shell input tap $((($1 + $3) / 2)) $((($2 + $4) / 2))
  sleep 4
}

"$adb" logcat -d > logcat.txt
read_screen | grep -o 'text="[^"]\+"' | head -30
tap_text "English"
"$adb" shell input swipe 540 1700 540 500 300
sleep 2
tap_text "Skip"
"$adb" exec-out screencap -p > screen-2-bill.png
"$adb" logcat -d > logcat.txt
read_screen | grep -o 'text="[^"]\+"' | head -40
grep -E "FATAL EXCEPTION|Capacitor/Console.*(E|Error)" logcat.txt || echo "No crashes in the log"
! grep -q "FATAL EXCEPTION" logcat.txt
