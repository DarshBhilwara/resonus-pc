# Resonus Desktop

Linux desktop build of Resonus: a Tauri shell around the Expo web export.

```sh
pnpm install
pnpm desktop:dev     # Expo dev server + Tauri window
pnpm desktop:build   # web export + native binary (AppImage via `tauri build`)
```

Needs Node 24, pnpm, Rust, and on Arch: `webkit2gtk-4.1 mpv patchelf squashfs-tools`.

## How native features work

On Android every native feature is an Expo module that JS reaches through
`requireOptionalNativeModule('Name')` (see `src/lib/*.ts`, `src/store/*.ts`).
The app already copes when a module is missing, so desktop supplies its own
implementations for those names, backed by Rust commands in `src-tauri/`.

## Layout

- `src-tauri/`: Rust shell (window, audio engine, MPRIS, tray, Discord, casting).
- `../dist-desktop/`: generated web bundle (git-ignored).

## Privacy

Nothing personal is kept in the repository. Your server address, login and
settings live only on your machine, in the app's own data folders
(`~/.local/share/io.github.ResonusDesktop` and `~/.config/io.github.ResonusDesktop`),
and the update token is kept in `desktop.json` there, readable by you alone.
The only network traffic besides your music server is the cast service on your
local network and, with a token set, the update check against your own
repository's releases on api.github.com.

To share this project, give a friend access to the repository (or copy it into
their account). The build workflow puts the repository it runs in into the app,
so their builds update from their own releases, and they use their own token.
