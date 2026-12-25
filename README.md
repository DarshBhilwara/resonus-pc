<p align="center">
  <img src="./assets/images/icon-transparent.png" width="110" alt="Resonus icon" />
</p>

<h1 align="center">Resonus for PC</h1>

<p align="center">
  <a href="https://github.com/juananzzz/resonus">Resonus</a> for the Linux desktop: Jam, radios, lyrics and all,
  <br />
  for Navidrome, OpenSubsonic, Jellyfin, Ampache, or the music on your computer.
</p>

<p align="center">
  <img src="./docs/screenshots/home.webp" width="900" alt="Home, with the library on the left and what is playing on the right" />
</p>

> [!IMPORTANT]
> **This is an unofficial, vibecoded project based on the original
> [Resonus](https://github.com/juananzzz/resonus) by [juananzzz](https://github.com/juananzzz).**
>
> It was made by taking Resonus's own code and changing what a desktop needs, with an
> AI (Claude Code) writing the changes. The app, its features and its look are the work
> of juananzzz and the Resonus contributors, and what runs it on a PC is mostly
> [Resonus Desktop](https://github.com/Jurry0503/resonus-desktop) by Jurry0503. None of
> them has anything to do with this version or supports it: please report problems with it
> [here](https://github.com/darshbhilwara/resonus-pc/issues), not to them.
>
> If you like it, the thanks belong to the original: [star it](https://github.com/juananzzz/resonus),
> [buy its author a coffee](https://ko-fi.com/juananzzz), and use it on your phone.

## What it looks like

| Album | Radio |
| :---: | :---: |
| <img src="./docs/screenshots/album.webp" alt="An album" /> | <img src="./docs/screenshots/radio.webp" alt="An artist's radio" /> |
| **Jam** | **Lyrics** |
| <img src="./docs/screenshots/jam.webp" alt="A Jam with two people" /> | <img src="./docs/screenshots/lyrics.webp" alt="Synced lyrics" /> |

<sub>The artists, albums and covers in the pictures are invented.</sub>

## What was changed

From Resonus, as it is: servers and logins, the player, Jam, artist radios, stations,
podcasts, lyrics, downloads and offline, Wrapped, themes and colours, 15 languages.

From [Resonus Desktop](https://github.com/Jurry0503/resonus-desktop) by Jurry0503, also
built on Resonus: the Tauri shell that runs it in a window, with mpv for the sound, media
keys, the tray and casting.

Added here:

- A desktop layout: library, search, now playing and a player bar around Resonus's
  own pages, song tables, and play buttons on the cards. In a narrow window, or with it
  switched off in Settings › Desktop, it is the phone's layout again.
- Lyrics that follow the song on the desktop, also word by word.
- Tighter security (below), a NixOS package, and a script to update from Resonus.

## Install

### AppImage

For most Linux systems. It carries what it needs, and updates itself.

1. Download `Resonus-PC-…-x86_64.AppImage` from the
   [latest release](https://github.com/darshbhilwara/resonus-pc/releases/latest).
2. Allow it to run, and open it:

   ```sh
   cd ~/Downloads
   chmod +x Resonus-PC-*.AppImage
   ./Resonus-PC-*.AppImage
   ```

   Or in the file manager: right click › Properties › allow running it as a program,
   then double click.
3. Sign in to your music server, or pick a folder with music on this computer.

It adds itself to the application menu the first time it runs. Keep the file somewhere
it can stay, such as `~/Applications`: the menu opens it from there, and updates replace it.

It needs an x86_64 computer with glibc 2.39 or newer: Ubuntu 24.04, Fedora 40, Debian 13,
or anything later. If it does not open:

- `fuse` or `fusermount` in the message: install `fuse3` with your package manager, or
  start it with `--appimage-extract-and-run`.
- On NixOS use the package below, or `appimage-run`.

To check the download: `sha256sum -c Resonus-PC-*.sha256`, with that file beside it.
To remove it, turn off Settings › Desktop › Show in the application menu, then delete the file.

### Nix

With flakes:

    nix profile install github:darshbhilwara/resonus-pc

On NixOS:

    # flake.nix
    inputs.resonus.url = "github:darshbhilwara/resonus-pc";
    # in the modules list
    inputs.resonus.nixosModules.default
    # optional
    programs.resonus.autoUpdate = true;    # build new releases daily, in the background
    programs.resonus.openFirewall = true;  # for casting: UDP 1900 and 49495, TCP 49494

### From source

With Node 24, pnpm, Rust, libmpv and WebKitGTK 4.1: `pnpm install`,
then `pnpm desktop:build`.

### Updates

The AppImage looks for a new release at start and every few hours, checks it against the
hash GitHub publishes, puts it in its own place and offers to restart. Settings › About
turns that off, or goes back to an older version. On NixOS `autoUpdate` does the same by
building each release on your computer.

Versions are the Resonus inside and which of ours on top: `0.8.14-pc.2` is the second
release for PC of Resonus 0.8.14.

## Together with the phone

- Playlists, favorites, ratings and play counts live on your server, so both have them.
- Home shows what the phone is playing and carries on with it here, and the other way round.
- Join a Jam from both with the same account: "Remote only" on the phone adds songs
  and votes while the PC plays. Jam needs Navidrome.
- The phone can cast to the PC, once you turn it on in Settings › Desktop.

## Security

- Logins are kept in the system's keyring, or in a file only you can read where there is none.
- The interface can reach the app's own folders, your Music folder (to read) and folders
  you pick, and nothing else on the disk.
- Being cast to is off until you turn it on. It then answers the local network only and
  plays streams, never files. Like all UPnP it has no password: anybody on that network
  can use it.
- Other programs get a copy of the cover, not its address, which has your login in it.
- Updates come only from this repository's releases, and the AppImage checks their hash.
  They are not signed: whoever controls the repository controls what is installed.
- This repository runs no workflows.

This is vibecoded software that no security professional has reviewed.

## Built with

React Native and Expo (Resonus itself), shown on the desktop by React Native Web; Tauri 2
and Rust for the window and everything native; mpv for the sound; SQLite for the library
on disk; TypeScript, Zustand and TanStack Query throughout.

- `src/`: Resonus, with small changes
- `desktop/shell/`: the desktop layout
- `desktop/runtime/`, `desktop/shims/`: what the desktop has in place of the phone's parts
- `desktop/src-tauri/`: the native side, in Rust

`scripts/update.sh` merges the newest Resonus, runs the tests and builds; if any of it
fails, everything goes back to how it was. `scripts/release.sh` then publishes a release.

## License

[GPL-3.0-or-later](./LICENSE), like Resonus and Resonus Desktop, whose copyrights stay with
their authors. See also [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
