# Run by a timer (see flake.nix): builds the newest release beside the installed
# one, as this user. The launcher starts whichever is newer.
set -euo pipefail
repo=darshbhilwara/resonus-pc
state="${XDG_STATE_HOME:-$HOME/.local/state}/resonus"
tag=$(curl -fsS --max-time 30 "https://api.github.com/repos/$repo/releases/latest" | jq -r '.tag_name // empty')
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+-pc\.[0-9]+$ ]] || { echo "no release to follow"; exit 0; }
new="${tag#v}"
have="$INSTALLED"
if [ -r "$state/latest/share/resonus-version" ]; then
  have=$(printf '%s\n' "$have" "$(cat "$state/latest/share/resonus-version")" | sort -V | tail -1)
fi
if [ "$(printf '%s\n' "$have" "$new" | sort -V | tail -1)" = "$have" ]; then echo "up to date ($have)"; exit 0; fi
mkdir -p "$state"
echo "building $new"
nix --extra-experimental-features 'nix-command flakes' build "github:$repo/$tag" --out-link "$state/latest.new"
[ "$(cat "$state/latest.new/share/resonus-version")" = "$new" ] || { echo "it says it is another version"; rm -f "$state/latest.new"; exit 1; }
mv -T "$state/latest.new" "$state/latest"
# The link that keeps it from the garbage collector was made for the old name.
nix-store --realise "$(readlink -f "$state/latest")" --add-root "$state/latest" >/dev/null
notify-send -i resonus-desktop "Resonus $new is ready" "It opens the next time you start Resonus." || true
