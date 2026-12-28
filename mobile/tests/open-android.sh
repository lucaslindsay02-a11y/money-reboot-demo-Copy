#!/usr/bin/env bash
# Fresh public Linux runner, blank profile, no sign-in, no store or user data.
set -euo pipefail
sdk="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
export PATH="$sdk/cmdline-tools/latest/bin:$sdk/platform-tools:$sdk/emulator:$PATH"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install 'emulator' "$image" >/dev/null
# SDK and emulator tools may use different user configuration roots.
export ANDROID_USER_HOME="$RUNNER_TEMP/phone"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
phone="$ANDROID_AVD_HOME/moneyreboot.avd"
echo no | avdmanager create avd --force -n moneyreboot -k "$image" -d pixel_6 --path "$phone"
test -s "$phone/config.ini"
printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$phone" > "$ANDROID_AVD_HOME/moneyreboot.ini"
emulator -list-avds | grep -Fx moneyreboot
if [[ ! -w /dev/kvm ]]; then sudo chown "$(id -un)" /dev/kvm; fi
emulator -avd moneyreboot -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics -gpu swiftshader -cores 2 -memory 3072 > "$RUNNER_TEMP/emulator.log" 2>&1 &
emu=$!
trap 'kill "$emu" 2>/dev/null || true' EXIT
for attempt in {1..60}; do
  if ! kill -0 "$emu" 2>/dev/null; then tail -40 "$RUNNER_TEMP/emulator.log"; exit 1; fi
  if adb get-state 2>/dev/null | grep -q device; then break; fi
  sleep 2
done
timeout 180 bash -c 'until adb shell getprop sys.boot_completed | grep -q 1; do sleep 2; done'
if ! command -v tesseract >/dev/null; then
  sudo apt-get update -qq
  sudo apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng
fi
# Wait out package initialization on the disposable phone. A completed
# Android boot does not mean the Pixel launcher is already responsive.
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell settings put system screen_off_timeout 600000
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
sleep 15
adb install android/app/build/outputs/apk/debug/app-debug.apk
mkdir -p build
for attempt in {1..6}; do
  adb shell am start -W -n com.mymoneyreboot.app/.MainActivity
  sleep 8
  adb shell pidof com.mymoneyreboot.app
  adb exec-out screencap -p > build/android-sign-in.png
  # WebView content may be missing from Android's initial UIAutomator tree.
  tesseract build/android-sign-in.png stdout --psm 6 > "$RUNNER_TEMP/sign-in.txt"
  if grep -Fi 'Member sign in' "$RUNNER_TEMP/sign-in.txt" && grep -Fi 'Phone settings' "$RUNNER_TEMP/sign-in.txt"; then
    exit 0
  fi
  cat "$RUNNER_TEMP/sign-in.txt"
  if grep -Eqi '(Pixel Launcher|System UI).*responding' "$RUNNER_TEMP/sign-in.txt"; then
    adb shell input keyevent KEYCODE_BACK
  fi
done
echo "The Android sign-in screen did not appear with phone settings."
exit 1
