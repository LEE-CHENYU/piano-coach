#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
build="$PWD/.build"
mkdir -p "$build"
if [[ -z "${BUILD_PYTHON:-}" ]]; then
    test -x "$build/venv/bin/python" || uv venv --python 3.11 "$build/venv"
    BUILD_PYTHON="$build/venv/bin/python"
    uv pip install --python "$BUILD_PYTHON" -r requirements.txt pyinstaller==6.17.0
fi
work=$(mktemp -d "$build/package.XXXXXX")
trap 'rm -rf "$work"' EXIT
app="$work/Piano Coach.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res" "$work/icon.iconset"
cp macos/Info.plist "$app/Contents/Info.plist"
for size in 16 32 128 256 512; do
    for scale in 1 2; do
        suffix=""
        [[ "$scale" == 1 ]] || suffix="@2x"
        pixels=$((size * scale))
        sips -z "$pixels" "$pixels" macos/PianoCoach.png --out "$work/icon.iconset/icon_${size}x${size}${suffix}.png" >/dev/null
    done
done
iconutil -c icns "$work/icon.iconset" -o "$res/PianoCoach.icns"
swiftc -swift-version 5 -parse-as-library -O -target "$(uname -m)-apple-macos14.0" macos/PianoCoach.swift -o "$bin/PianoCoach"
# Only these static files travel with the executable. Player state is read from Application Support.
data=()
for file in voicing.html voicing.css voicing.js voicing-score.js plan-summary.js next.js next.css next.html alignment.js camo-light.js curriculum.js fingering.js history.js learn.js lesson.js \
    performance-score.js performance.js practice-log.js profile.js scene.js take-analysis.js take-recorder.js three.module.js \
    learn.css lesson.css performance.css profile.css learn.html history.html performance.html profile.html passacaglia.html camo_light.applescript; do
    data+=(--add-data "$PWD/$file:.")
done
for file in assets/right-hand.glb assets/HAND-LICENSE.txt assets/vexflow.js assets/VEXFLOW-LICENSE.txt assets/repertoire/catalog.json; do
    data+=(--add-data "$PWD/$file:$(dirname "$file")")
done
data+=(--add-data "$PWD/assets/three:assets/three")
for piece in sarabande fur-elise ave-maria moonlight chopin-prelude-e-minor; do
    data+=(--add-data "$PWD/assets/repertoire/$piece:assets/repertoire/$piece")
done
"$BUILD_PYTHON" -m PyInstaller --noconfirm --onedir --name piano-service --copy-metadata python-rtmidi \
    --distpath "$work/frozen" --workpath "$work/pyi" --specpath "$work" \
    "${data[@]}" passacaglia.py
mv "$work/frozen/piano-service" "$res/service"
cp -R notices "$res/Notices"
"$BUILD_PYTHON" - "$res/Notices/PyInstaller.txt" <<'PY'
from importlib.metadata import distribution
from pathlib import Path
import shutil, sys
dist=distribution('pyinstaller')
file=next(f for f in dist.files if str(f).endswith('/licenses/COPYING.txt'))
shutil.copyfile(dist.locate_file(file),Path(sys.argv[1]))
PY
codesign --force --deep --sign - "$app"
codesign --verify --deep --strict "$app"
mkdir -p dist
archive="Piano-Coach-macOS-$(uname -m).zip"
ditto -c -k --keepParent --norsrc "$app" "$work/$archive"
if [[ -d 'dist/Piano Coach.app' ]]; then mv 'dist/Piano Coach.app' "$work/previous.app"; fi
mv "$app" 'dist/Piano Coach.app'
mv "$work/$archive" "dist/$archive"
