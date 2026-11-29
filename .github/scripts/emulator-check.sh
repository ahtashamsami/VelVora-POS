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
# Keyboard check: tap the password field (lower one) on the login screen and capture again
SIZE=$(adb shell wm size | grep -o '[0-9]*x[0-9]*' | tail -1)
W=${SIZE%x*}; H=${SIZE#*x}
adb shell input tap $((W / 2)) $((H * 68 / 100))
sleep 4
adb exec-out screencap -p > screen-keyboard.png
grep -E "VelvoraDiag|Capacitor/Console|AndroidRuntime|FATAL" logcat.txt | head -200 > diag.txt
cat diag.txt
exit 0
