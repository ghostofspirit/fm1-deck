#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export MACOSX_DEPLOYMENT_TARGET=12.0
rustup target add --toolchain stable aarch64-apple-darwin x86_64-apple-darwin
host=$(rustc +stable -vV | sed -n 's/^host: //p')
case "$host" in
  aarch64-apple-darwin) other=x86_64-apple-darwin ;;
  x86_64-apple-darwin) other=aarch64-apple-darwin ;;
  *) echo "Expected a macOS build host" >&2; exit 1 ;;
esac
cargo +stable build --manifest-path src-tauri/Cargo.toml --release --locked --features player
cargo +stable build --manifest-path src-tauri/Cargo.toml --release --locked --features player --target "$other"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
app="$stage/FM-1 Deck.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$stage/deck.iconset" artifacts
exe="$app/Contents/MacOS/fm1-deck"
lipo -create src-tauri/target/release/fm1-deck "src-tauri/target/$other/release/fm1-deck" -output "$exe"
lipo "$exe" -verify_arch arm64 x86_64
lipo "$exe" -archs
for size in 16 32 128 256; do
  sips -z "$size" "$size" src-tauri/icons/icon.png --out "$stage/deck.iconset/icon_${size}x${size}.png" >/dev/null
  if (( size < 256 )); then
    sips -z "$((size*2))" "$((size*2))" src-tauri/icons/icon.png --out "$stage/deck.iconset/icon_${size}x${size}@2x.png" >/dev/null
  fi
done
iconutil -c icns "$stage/deck.iconset" -o "$app/Contents/Resources/deck.icns"
cp COPYING THIRD_PARTY.md docs/STUDIO.md "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>fm1-deck</string>
<key>CFBundleName</key><string>FM-1 Deck</string>
<key>CFBundleIdentifier</key><string>studio.serotoninja.fm1deck</string>
<key>CFBundleIconFile</key><string>deck.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.1.0</string>
<key>CFBundleVersion</key><string>1.1.0b1</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>12.0</string>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
python3 -c 'import sys, subprocess;subprocess.run([sys.argv[1],"--check-player"],check=True,timeout=90)' "$exe"
ditto -c -k --keepParent "$app" artifacts/FM1-Deck-Studio-macOS-universal.zip
