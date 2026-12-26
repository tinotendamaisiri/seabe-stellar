#!/bin/sh
# Builds what people download from the site: the computer helper, the browser
# add-on and the Android app. Run it after changing any of them.
set -eu
cd "$(dirname "$0")/.."
public="$PWD/web/public"
mkdir -p "$public"

npm pack ./web/meter --pack-destination "$public" --silent
mv "$public"/seabe-meter-*.tgz "$public/meter.tgz"

rm -f "$public/seabe-browser.zip"
(cd browser && zip -qrX "$public/seabe-browser.zip" .)

(cd android && gradle --no-daemon -q testDebugUnitTest lintDebug assembleDebug)
cp android/app/build/outputs/apk/debug/app-debug.apk "$public/seabe.apk"
ls -l "$public"
