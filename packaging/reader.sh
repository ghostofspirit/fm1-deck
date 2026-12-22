#!/usr/bin/env bash
# Stage the official, pinned M-Flasher CLI for the native RPM only.
set -euo pipefail
dest=${1:?pass the RPM staging directory}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
pkg=m-flasher-0.13.0-linux-x86_64.tar.gz
if [[ -n "${M_FLASHER_ARCHIVE:-}" ]];then
 cp "$M_FLASHER_ARCHIVE" "$tmp/$pkg"
else
 curl -fsSL --proto '=https' --proto-redir '=https' --max-time 120 "https://github.com/jvitkauskas/m-flasher/releases/download/v0.13.0/$pkg" -o "$tmp/$pkg"
fi
(cd "$tmp"; echo "8e5b3ff14328caed7ea27984801b081fb4edf5505926d17d4935d7416f5f741d  $pkg" | sha256sum -c -
 tar -xf "$pkg" m-flasher/m-flasher m-flasher/LICENSE)
install -Dm755 "$tmp/m-flasher/m-flasher" "$dest/libexec/fm1-deck/m-flasher"
install -Dm644 "$tmp/m-flasher/LICENSE" "$dest/share/licenses/fm1-deck/M-Flasher"
install -Dm644 packaging/70-fm1-deck.rules "$dest/lib/udev/rules.d/70-fm1-deck.rules"
