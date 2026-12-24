# Resonus for PC

[Resonus](https://github.com/juananzzz/resonus), the music player for Navidrome,
OpenSubsonic, Jellyfin and Ampache, in a layout made for the Linux desktop: your
library on the left, what is playing on the right, the player along the bottom.

It runs the Android app's own code, so Jam, the artist radios, lyrics, downloads,
Wrapped and the rest work as they do on the phone, with the same servers. This is
not an official release of Resonus.

## Install

With Nix (flakes):

    nix profile install github:darshbhilwara/resonus-pc

On NixOS:

    # flake.nix
    inputs.resonus.url = "github:darshbhilwara/resonus-pc";
    # in the modules list
    inputs.resonus.nixosModules.default
    # only for casting: opens UDP 1900 and 49495, and TCP 49494
    programs.resonus.openFirewall = true;

Elsewhere, with Node 24, pnpm, Rust, libmpv and WebKitGTK 4.1: `pnpm install`,
then `pnpm desktop:build`.

## With the phone

- Playlists, favorites, ratings and play counts are the server's, so both have them.
- Home shows what the phone is playing and carries on with it here, and the other
  way round.
- Join a Jam from both with the same account; "Remote only" on the phone adds
  songs and votes while the PC plays.
- The phone can cast to the PC: Settings › Desktop turns it on.

## Security

What the desktop version does beyond the app itself:

- Logins are kept in the system's keyring, or in a file only you can read where
  there is none.
- The interface can only reach the app's own folders, your Music folder (to read)
  and folders you pick.
- Being cast to is off until you turn it on. It then answers the local network
  only, and plays streams, never files. Like all UPnP it has no password: anybody
  on that network can use it.
- Other programs get a copy of the cover, not its address, which has your login in it.
- It does not update itself, and this repository runs no workflows.

## Updating the code

`scripts/update.sh` merges the newest Resonus and desktop shell, runs the tests and
builds. If any of it fails, everything goes back to how it was.

The desktop layout is in `desktop/shell/`, the native side in `desktop/src-tauri/`.

## Credits and license

Resonus is by [juananzzz](https://github.com/juananzzz/resonus) and its contributors.
The Tauri shell it runs in comes from [Resonus Desktop](https://github.com/Jurry0503/resonus-desktop)
by Jurry0503. GPL-3.0-or-later, like both: see [LICENSE](../LICENSE) and
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
