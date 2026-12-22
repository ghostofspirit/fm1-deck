#!/usr/bin/env bash
# Build the upstream USB transport for Flatpak. No SCSI device access needed.
set -euo pipefail
out=${1:?Flatpak files directory}
rev=018e3de02f7395f576a5b49f183102e045d09535
cache="${XDG_CACHE_HOME:-$HOME/.cache}/fm1-deck-build"
src="${M_FLASHER_SOURCE:-$cache/m-flasher-$rev}"
if [[ ! -d "$src/.git" ]];then
 git init -q "$src"
 git -C "$src" fetch --quiet --depth=1 https://github.com/jvitkauskas/m-flasher.git "$rev"
 git -C "$src" checkout --quiet --detach FETCH_HEAD
fi
[[ $(git -C "$src" rev-parse HEAD) == "$rev" ]]
git -C "$src" diff --quiet HEAD --
export CARGO_TARGET_DIR="${M_FLASHER_TARGET:-$cache/target}"
export CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=1
unset RUSTFLAGS
cargo build --manifest-path "$src/Cargo.toml" --locked --features usb --release
install -Dm755 "$CARGO_TARGET_DIR/release/m-flasher" "$out/libexec/fm1-deck/m-flasher"
(cd "$out/libexec/fm1-deck" && sha256sum m-flasher | cut -d' ' -f1 >m-flasher.sha256)
