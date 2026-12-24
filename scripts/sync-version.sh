#!/usr/bin/env bash
# Gives the desktop's native side the version of the Resonus inside it (app.json).
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(sed -n 's/^    "version": "\(.*\)",$/\1/p' app.json | head -1)
[ -n "$v" ] || { echo "no version in app.json"; exit 1; }
cd desktop/src-tauri
sed -i "0,/\"version\": \"[^\"]*\"/s//\"version\": \"$v\"/" tauri.conf.json
sed -i "0,/^version = \"[^\"]*\"/s//version = \"$v\"/" Cargo.toml
sed -i "/^name = \"resonus-desktop\"$/{n;s/^version = .*/version = \"$v\"/}" Cargo.lock
echo "desktop is $v"
