#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
id=studio.serotoninja.fm1deck
version=$(sed -n 's/^version="\([^"]*\)"/\1/p' src-tauri/Cargo.toml)
grep -Fxq "Version: ${version%%-*}" packaging/fm1-deck.spec
[[ $(uname -m) == x86_64 ]]
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}"
cargo build --manifest-path src-tauri/Cargo.toml --release --locked
out="${OUT_DIR:-$PWD/dist}"
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
p="$tmp/payload"
install -Dm755 "$CARGO_TARGET_DIR/release/fm1-deck" "$p/bin/fm1-deck"
install -Dm644 src-tauri/icons/icon.png "$p/share/icons/hicolor/256x256/apps/$id.png"
install -Dm644 "packaging/$id.desktop" "$p/share/applications/$id.desktop"
install -Dm644 "packaging/$id.metainfo.xml" "$p/share/metainfo/$id.metainfo.xml"
install -Dm644 COPYING "$p/share/licenses/fm1-deck/COPYING"
install -Dm644 THIRD_PARTY.md "$p/share/licenses/fm1-deck/THIRD_PARTY.md"
install -Dm644 README.md "$p/share/doc/fm1-deck/README.md"
install -Dm644 README.ru.md "$p/share/doc/fm1-deck/README.ru.md"
desktop-file-validate "$p/share/applications/$id.desktop"
appstreamcli validate --no-net "$p/share/metainfo/$id.metainfo.xml"
mkdir -p "$tmp/rpm/SOURCES"
bash packaging/reader.sh "$p"
tar -C "$tmp" -czf "$tmp/rpm/SOURCES/payload.tar.gz" payload
rpmbuild --define "_buildhost localhost" --define "_topdir $tmp/rpm" -bb packaging/fm1-deck.spec
flatpak build-init "$tmp/app" "$id" org.gnome.Platform org.gnome.Platform 51
cp -a "$p/bin" "$p/share" "$tmp/app/files/"
bash packaging/usb-reader.sh "$tmp/app/files"
flatpak build-finish --command=fm1-deck --share=network --share=ipc \
  --socket=wayland --socket=fallback-x11 --socket=pulseaudio --device=dri --device=usb --filesystem=xdg-download/FM1-Backups:create --filesystem=xdg-download/FM1-Recordings:create "$tmp/app"
flatpak build-export "$tmp/repo" "$tmp/app" stable
bundle="fm1-deck-$version-x86_64.flatpak"
flatpak build-bundle --runtime-repo=https://flathub.org/repo/flathub.flatpakrepo \
  "$tmp/repo" "$tmp/$bundle" "$id" stable
rpmfile=("$tmp"/rpm/RPMS/x86_64/fm1-deck-*.rpm)
cp "${rpmfile[0]}" "$tmp/$bundle" "$out/"
(cd "$out" && sha256sum "$(basename "${rpmfile[0]}")" "$bundle" > SHA256SUMS)
