#!/usr/bin/env bash
# Publishes what is committed as a release: tests, AppImage, a try of it on clean
# systems, and only then the tag and GitHub.
#
#   scripts/release.sh          this version (0.8.14-pc.1)
#   scripts/release.sh next     another one of ours on the same Resonus (pc.2)
#
# Every copy that updates by itself installs what this publishes.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Commit first."; exit 1; }
gh() { if [ -n "$(type -P gh)" ]; then command gh "$@"; else nix shell nixpkgs#gh -c gh "$@"; fi; }
gh auth status >/dev/null 2>&1 || { echo "Sign in first: gh auth login"; exit 1; }
[ "${1:-}" != next ] || echo $(($(cat PC_VERSION) + 1)) > PC_VERSION
v=$(scripts/sync-version.sh)
[ -z "$(git status --porcelain)" ] || { git add -A; git commit -q -m "Version $v"; }
! git ls-remote --exit-code --tags origin "v$v" >/dev/null || { echo "v$v is published already: use 'next'."; exit 1; }
echo "Testing $v"
nix develop --command bash -c 'pnpm install --frozen-lockfile >/dev/null && pnpm -s typecheck && pnpm -s test >/dev/null && node scripts/parity.mjs && cd desktop/src-tauri && cargo test --release --locked >/dev/null 2>&1' || { echo "The tests do not pass."; exit 1; }
nix build . || { echo "The Nix package does not build."; exit 1; }
[ -f "release/Resonus-PC-$v-x86_64.AppImage" ] && [ "$(cat "release/$v.commit" 2>/dev/null)" = "$(git rev-parse HEAD)" ] || scripts/appimage.sh
# On clean systems, sound included. Nothing is tagged or published before this.
scripts/test-appimage.sh
notes="release-notes/pc/$v.md"
[ -f "$notes" ] || { mkdir -p release; notes="release/notes.md"; echo "Resonus ${v%-pc.*} for PC." > "$notes"; }
git tag -a "v$v" -m "Resonus for PC $v"
git push origin HEAD:main "v$v"
gh release create "v$v" "release/Resonus-PC-$v-x86_64.AppImage" "release/Resonus-PC-$v-x86_64.AppImage.sha256" \
  --repo darshbhilwara/resonus-pc --title "Resonus for PC $v" --notes-file "$notes"
