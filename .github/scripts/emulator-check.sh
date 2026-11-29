#!/usr/bin/env bash
# Installs the APK on the CI emulator, opens it and saves the device log + a screenshot.
set -x
adb wait-for-device
adb install -r VelVora-POS.apk
adb logcat -c
adb shell am start -n com.velvora.pos/.MainActivity
sleep 40
adb logcat -d > logcat.txt
adb exec-out screencap -p > screen.png
grep -E "VelvoraDiag|Capacitor/Console|AndroidRuntime|FATAL" logcat.txt | head -200 > diag.txt
cat diag.txt
exit 0
