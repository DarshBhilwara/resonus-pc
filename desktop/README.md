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
