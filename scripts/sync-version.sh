#!/usr/bin/env bash
# One version everywhere: the Resonus inside, and which of ours on top of it
# (PC_VERSION), as in 0.8.14-pc.1. A new Resonus starts again at pc.1.
set -euo pipefail
cd "$(dirname "$0")/.."
r=$(sed -n 's/^    "version": "\(.*\)",$/\1/p' app.json | head -1)
[ -n "$r" ] || { echo "no version in app.json"; exit 1; }
before=$(sed -n 's/^version = "\([^"-]*\).*"$/\1/p' desktop/src-tauri/Cargo.toml | head -1)
[ "$before" = "$r" ] || echo 1 > PC_VERSION
v="$r-pc.$(cat PC_VERSION)"
cd desktop/src-tauri
sed -i "0,/\"version\": \"[^\"]*\"/s//\"version\": \"$v\"/" tauri.conf.json
sed -i "0,/^version = \"[^\"]*\"/s//version = \"$v\"/" Cargo.toml
sed -i "/^name = \"resonus-desktop\"$/{n;s/^version = .*/version = \"$v\"/}" Cargo.lock
echo "$v"
