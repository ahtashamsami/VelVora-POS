#!/usr/bin/env bash
# Runs the APK on the CI emulator and saves screenshots + the device log.
# 1) Upgrade test: install the PREVIOUS build, open it, then install this build over it
#    (like a real phone update) and check the new screens appear.
# 2) Keyboard test: tap the password field and capture the screen.
set -x
RUN="$1"
PREV=$((RUN - 1))
adb wait-for-device
adb logcat -c

if curl -fsSL -o prev.apk "https://github.com/${GITHUB_REPOSITORY}/releases/download/apk-build-${PREV}/VelVora-POS.apk"; then
  adb install prev.apk 2>&1 | tee -a install.txt
  adb shell am start -n com.velvora.pos/.MainActivity
  sleep 35
  adb exec-out screencap -p > screen-old.png
  adb shell am force-stop com.velvora.pos
fi

if ! adb install -r VelVora-POS.apk 2>&1 | tee -a install.txt | grep -q Success; then
  echo "UPGRADE FAILED - reinstalling clean" | tee -a install.txt
  adb uninstall com.velvora.pos
  adb install VelVora-POS.apk 2>&1 | tee -a install.txt
fi
adb shell dumpsys package com.velvora.pos | grep -E "versionCode|versionName|lastUpdateTime" | tee -a install.txt
adb shell am start -n com.velvora.pos/.MainActivity
sleep 30
# Emulator's Play services sometimes restarts and takes the app down: open it again if so
if ! adb shell pidof com.velvora.pos >/dev/null; then
  adb shell am start -n com.velvora.pos/.MainActivity
  sleep 25
fi
adb exec-out screencap -p > screen-upgraded.png
cp screen-upgraded.png screen.png

SIZE=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1)
W=${SIZE%x*}; H=${SIZE#*x}
adb shell input tap $((W / 2)) $((H * 68 / 100))
sleep 4
adb exec-out screencap -p > screen-keyboard.png

adb logcat -d > logcat.txt
{ cat install.txt; grep -E "VelvoraDiag|AndroidRuntime|FATAL|Registering plugin instance" logcat.txt | head -200; } > diag.txt
cat diag.txt
exit 0
