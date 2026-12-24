#!/usr/bin/env bash
# Builds release/Resonus-PC-<version>-x86_64.AppImage and its checksum, in Docker,
# from what is committed.
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(sed -n 's/^    "version": "\(.*\)",$/\1/p' app.json | head -1)
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
git archive --format=tar HEAD | docker build -f scripts/appimage.Dockerfile --output "type=local,dest=$out" -
mkdir -p release
name="Resonus-PC-$v-x86_64.AppImage"
mv "$out"/*.AppImage "release/$name"
chmod 755 "release/$name"
(cd release && sha256sum "$name" > "$name.sha256")
ls -lh "release/$name"
