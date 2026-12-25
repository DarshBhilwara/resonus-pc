#!/usr/bin/env bash
# Tries an AppImage on clean Ubuntu and Fedora systems: scripts/release.sh does not
# publish one that fails. Pictures of each step are left in release/test/.
#
#   scripts/test-appimage.sh [file]
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(scripts/sync-version.sh)
app=$(realpath "${1:-release/Resonus-PC-$v-x86_64.AppImage}"); [ -z "${2:-}" ] || v=$2
port=14599; tmp=$(mktemp -d); pid=
trap '[ -z "$pid" ] || kill "$pid" 2>/dev/null || true; rm -rf "$tmp"' EXIT
mkdir -p "$tmp/music/Tester/Tones" "$tmp/data"
for t in "1 Zulutone 440" "2 Second 660"; do read -r n title hz <<<"$t"
  nix shell nixpkgs#ffmpeg -c ffmpeg -loglevel error -f lavfi -i "sine=frequency=$hz:duration=90" -metadata title="$title" \
    -metadata artist=Tester -metadata album=Tones -metadata track="$n" "$tmp/music/Tester/Tones/$n.flac"; done
nav=$(nix build --no-link --print-out-paths nixpkgs#navidrome)/bin/navidrome
ND_MUSICFOLDER=$tmp/music ND_DATAFOLDER=$tmp/data ND_PORT=$port ND_ADDRESS=127.0.0.1 ND_LOGLEVEL=error ND_ENABLEEXTERNALSERVICES=false \
  ND_ENABLEINSIGHTSCOLLECTOR=false "$nav" >"$tmp/nav.log" 2>&1 & pid=$!
for _ in $(seq 30); do curl -fs "http://127.0.0.1:$port/ping" >/dev/null && break; sleep 1; done
curl -fsS "http://127.0.0.1:$port/auth/createAdmin" -d '{"username":"tester","password":"test"}' >/dev/null; sleep 4
bad=0
for d in ubuntu fedora; do
  echo "$d, $v"
  out="release/test/$d"; rm -rf "$out"; mkdir -p "$out"
  docker build -q -t "resonus-test-$d" -f "scripts/appimage-test/$d.Dockerfile" scripts/appimage-test >/dev/null
  timeout 240 docker run --rm --network host --shm-size 1g --device /dev/fuse --cap-add SYS_ADMIN --security-opt apparmor=unconfined \
    -e SERVER="http://127.0.0.1:$port" -v "$app:/app.AppImage:ro" -v "$PWD/scripts/appimage-test/inside.sh:/inside.sh:ro" -v "$PWD/$out:/out" \
    "resonus-test-$d" bash /inside.sh "$v" || bad=1
done
[ $bad = 0 ] && echo "The AppImage passes." || { echo "The AppImage does NOT pass: see release/test/."; exit 1; }
