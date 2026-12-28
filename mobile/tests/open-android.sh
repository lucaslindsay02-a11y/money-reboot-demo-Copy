#!/usr/bin/env bash
# Fresh public Linux runner, blank profile, no sign-in, no store or user data.
set -euo pipefail
sdk="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install 'emulator' "$image" >/dev/null
echo no | avdmanager create avd -n moneyreboot -k "$image" -d pixel_6
if [[ ! -w /dev/kvm ]]; then sudo chown "$(id -un)" /dev/kvm; fi
emulator -avd moneyreboot -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics -gpu swiftshader_indirect -cores 2 > "$RUNNER_TEMP/emulator.log" 2>&1 &
emu=$!
trap 'kill "$emu" 2>/dev/null || true' EXIT
timeout 150 adb wait-for-device || { tail -30 "$RUNNER_TEMP/emulator.log"; exit 1; }
timeout 180 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
adb shell input keyevent 82
adb install android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.mymoneyreboot.app/.MainActivity
sleep 8
adb shell pidof com.mymoneyreboot.app
mkdir -p build
adb exec-out screencap -p > build/android-sign-in.png
adb shell uiautomator dump /sdcard/screen.xml
adb shell cat /sdcard/screen.xml | grep 'Member sign in' >/dev/null
