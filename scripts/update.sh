#!/usr/bin/env bash
# Brings in the newest release of Resonus, checks it, and builds it.
#
#   scripts/update.sh
#
# Two places are followed: `resonus` (the Android app itself) and `port` (the
# desktop shell it is built on). Nothing is kept unless it merges, passes the
# tests and builds: otherwise this goes back to exactly where it started.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -z "$(git status --porcelain)" ] || { echo "There are changes that are not committed. Commit or stash them first."; exit 1; }
git remote get-url resonus >/dev/null 2>&1 || git remote add resonus https://github.com/juananzzz/resonus
git remote get-url port >/dev/null 2>&1 || git remote add port https://github.com/Jurry0503/resonus-desktop
git config rerere.enabled true # a conflict solved once is solved the same way next time

log=$(mktemp); trap 'rm -f "$log"' EXIT
start=$(git rev-parse HEAD)
back() { git merge --abort 2>/dev/null || true; git reset -q --hard "$start"; echo; echo "✗ $1"; echo "  Nothing was changed: you still have $(version)."; exit 1; }
version() { sed -n 's/^    "version": "\(.*\)",$/\1/p' app.json | head -1; }
dev() { nix develop --command "$@"; }
# Left out on purpose (a Soulseek downloader and the server helper it needs):
# not to come back with a merge.
LEFT_OUT="server src/lib/getMusic.ts src/lib/sync.ts src/components/GetMusic.tsx test/syncMerge.test.ts .github/workflows .github/ISSUE_TEMPLATE"
# Written by scripts from the rest of the code, so either side will do.
GENERATED="docs/TRANSLATION-CONTEXT.md src/lib/settingsIndex.generated.ts"

merge() {
  git merge-base --is-ancestor "$1" HEAD && { echo "$1: nothing new"; return 0; }
  echo "Merging $1 ($(git rev-list --count "HEAD..$1") commits)"
  if ! git merge --no-edit "$1" >/dev/null 2>&1; then
    for f in $GENERATED; do git checkout --theirs -- "$f" 2>/dev/null && git add "$f"; done
    git checkout --ours -- README.md 2>/dev/null && git add README.md
    git rm -qf --ignore-unmatch .github/README.md >/dev/null
    git rm -rqf --ignore-unmatch $LEFT_OUT >/dev/null
    # What rerere put right by itself is still listed until it is added.
    for f in $(git diff --name-only --diff-filter=U); do grep -q '^<<<<<<< ' "$f" || git add "$f"; done
    left=$(git diff --name-only --diff-filter=U)
    [ -z "$left" ] || { echo "$left" | sed 's/^/  conflict: /'; return 1; }
    git commit -q --no-edit
  fi
  # Their workflows build and publish for their repositories, and one merges
  # new code by itself: none of that is to run from this one.
  if [ -n "$(git ls-files $LEFT_OUT)" ]; then
    git rm -rqf --ignore-unmatch $LEFT_OUT
    git commit -q --amend --no-edit
  fi
}

old=$(version)
git fetch -q resonus main 'refs/tags/v*:refs/tags/v*'
git fetch -q port desktop
# The newest release and not what is being worked on: our version names it.
release=$(git tag -l 'v[0-9]*' --sort=-v:refname | grep -E '^v[0-9.]+$' | head -1)
[ -n "$release" ] || back "No Resonus release was found."
echo "Newest Resonus release: $release"
merge "$release" || back "Resonus $release touches the same lines as the desktop version. Ask Claude Code here to \"merge $release, see HANDOFF.md\"."
at=$(git rev-parse HEAD)
# The desktop shell follows Resonus's unreleased work, which would come with it.
if ! git merge-base --is-ancestor "$(git merge-base port/desktop resonus/main)" "$release"; then
  echo "port/desktop: waits for the next Resonus release (it has unreleased work in it)"
else merge port/desktop || { git merge --abort; git reset -q --hard "$at"; echo "  (desktop shell left as it was; ask Claude Code to \"merge port/desktop\" if you want its changes)"; }; fi
if [ "$(git rev-parse HEAD)" = "$start" ]; then echo "✓ Already up to date ($old)."; exit 0; fi

echo "Checking"
dev pnpm install --frozen-lockfile >/dev/null || back "The dependencies did not install."
dev node scripts/i18n-docs.mjs >/dev/null
dev node scripts/settings-index.mjs >/dev/null
scripts/sync-version.sh >/dev/null
dev pnpm -s typecheck || back "The code does not fit together after the merge."
dev pnpm -s test >"$log" 2>&1 || { tail -30 "$log"; back "A test fails after the merge."; }

dev node scripts/parity.mjs || { echo "  Something of the original is missing: SOP.md, \"Nothing of the original is lost\"."; back "Not everything in $release is here."; }

echo "Building"
# Always asked again: with an old hash Nix would quietly reuse the old packages.
echo -n "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" > pnpm-hash
hash=$(nix build --no-link .#default.pnpmDeps 2>&1 | sed -n 's/.*got: *\(sha256-[^ ]*\).*/\1/p' | head -1) || true
[ -n "$hash" ] || back "Could not download the packages."
echo -n "$hash" > pnpm-hash
nix build . || back "It does not build."

git add -A
git diff --cached --quiet || git commit -q -m "Update to Resonus $(version)"
echo
echo "✓ Resonus $old → $(version)"
echo "  Run it:     ./result/bin/resonus-desktop"
echo "  Publish it: scripts/release.sh"
echo "  Go back:    git reset --hard $start"
