# Resonus Desktop

A Linux desktop build of [Resonus](https://github.com/juananzzz/resonus): the
phone app's interface in a window (a narrow, tall side panel by default, freely
resizable), with a real audio engine, system media controls and a few desktop
extras. It is a Tauri 2 shell around the app's Expo web export, with libmpv for
audio. Everything is built on top of the real Resonus, so upstream's features
and fixes come with it.

## Install

### The AppImage (recommended)

Every build is published on the repository's Releases page as an `.AppImage`.
The repository is private, so download with the GitHub CLI (`gh auth login`
first):

```sh
gh release download --repo OWNER/resonus-desktop --pattern '*.AppImage' --clobber
chmod +x *.AppImage
./*.AppImage
```

Replace `OWNER` with the account that owns the repository. Close the app before
downloading over a running copy ("text file busy").

It carries its own libmpv and WebKit, so nothing else needs installing. If it
refuses to start, your system may lack FUSE 2 (`fuse2` on Arch, `libfuse2` on
Debian/Ubuntu), or run it with `--appimage-extract-and-run`.

Log in to your server in the app on first start. The login is kept on your
machine only.

### From source

Needs Node 24, pnpm, Rust, and the system libraries.

Arch:

```sh
sudo pacman -S webkit2gtk-4.1 mpv patchelf squashfs-tools libayatana-appindicator
```

Debian/Ubuntu:

```sh
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev libmpv-dev libssl-dev libdbus-1-dev libasound2-dev patchelf
```

Then, from the repository root:

```sh
pnpm install
pnpm desktop:dev     # Expo dev server (port 8097) + Tauri window (hot reload)
pnpm desktop:build   # web export + release binary + AppImage
```

The AppImage ends up in `desktop/src-tauri/target/release/bundle/appimage/`.
A build made by hand does not update itself (see Updates).

## What it adds

- **Audio**: libmpv, gapless, ReplayGain, a 10-band equalizer, and a choice of
  output device (Settings › Desktop). The app's volume is set on the output
  stream itself, so the system mixer shows the same level. The last volume is
  remembered; the first start is at 50 %.
- **Media controls**: MPRIS, so media keys and the desktop's media widget work.
  Optional tray icon, close to tray, start minimized, always on top, and
  remembered window size (Wayland cannot restore a position).
- **Keyboard shortcuts** (in the window): Space play/pause, ←/→ seek, ↑/↓
  volume, N next, P previous, S shuffle, R repeat, F5 or Ctrl+R refresh. Step
  sizes are adjustable.
- **Local library**: play music from a folder on disk (your Music folder or one
  you pick), next to or instead of a server.
- **Cast target**: the desktop shows up in the Output sheet of Resonus on your
  phone (it appears as a UPnP/DLNA renderer), so you can send playback to it.
  A "Playing from your phone" bar shows what is playing, with pause and stop;
  starting music on the desktop takes over and stops the cast. Turn it off in
  Settings › Desktop › Cast.
- **Playing elsewhere**: Home shows what your other devices are playing and
  lets you continue it here.
- **Volume**: in the mini player a speaker button opens a slider; in the full
  player a pill with the speaker icon, a slider and the percentage sits in the
  bottom row. Clicking the speaker mutes, and again restores 30 %.
- **Scrolling with a mouse**: sideways rows (chips, carousels) scroll with
  Shift + wheel, with the plain wheel when the page cannot scroll up or down,
  and by dragging with the mouse.
- **Application menu**: Settings › Desktop › System › "Show in the application
  menu" adds the app to the launcher. With it, the taskbar's media popup shows
  the right state, volume and play/pause/skip buttons.

- **Casting to speakers**: network speakers and TVs (UPnP/DLNA, Sonos as a
  single speaker) show up in the Output sheet. Songs that only exist on this
  computer cannot be cast, and there is a short gap between songs.
- **Extras**: a side panel for queue and lyrics, a right-click menu on songs,
  a mini window, quick search (Ctrl+K), a popup on song change, a visualizer,
  global hotkeys you can rebind, Discord status, listening stats and smart
  playlists. The popup and the visualizer are off until you turn them on.

Each of these has a switch in Settings › Desktop.

### Firewall

For the cast target to be found, the phone must reach the desktop on the local
network: UDP 1900 (discovery) and TCP 49494 (control). With `ufw`:

```sh
sudo ufw allow from 192.168.1.0/24 to any port 1900 proto udp
sudo ufw allow from 192.168.1.0/24 to any port 49494 proto tcp
```

To find speakers to cast to, their answers must get in as well:

```sh
sudo ufw allow from 192.168.1.0/24 to any port 49495 proto udp
```

Use your own network's range. The phone and the computer must be on the same
network, and the router must not isolate Wi-Fi from wired devices.

## Updates

The build workflow publishes each build as a release tagged `desktop-<number>`,
and the AppImage can update itself from them. The app checks once shortly after
start; when a newer build exists, a bar offers to install it.

In Settings › Desktop › Updates you can turn updates off, or pick an older build
to go back to. Only AppImages from the workflow update; a build made by hand
has no build number and never does.

While the repository is private the app needs a token to read it (a
fine-grained token for this repository only, with **Contents: Read-only**),
pasted in the same place. A public repository needs none.

## Keeping up with Resonus

`.github/workflows/desktop-sync.yml` merges the real Resonus (`upstream/main`)
into `desktop` every Monday and can be run by hand. A clean merge is pushed and
the build workflow then makes a new release. A merge that conflicts is not
pushed: it opens an issue, and the conflict is resolved by hand. Upstream's own
workflows are kept out of the merge, since this fork does not use them.

To merge by hand:

```sh
git fetch upstream
git merge upstream/main
```

## How it works

On Android every native feature is an Expo module that JS reaches through
`requireOptionalNativeModule('Name')` (see `src/lib/*.ts`, `src/store/*.ts`).
The app already copes when a module is missing, so desktop supplies its own
implementations for those names, backed by Rust commands in `src-tauri/`.
Upstream files are changed as little as possible; the Metro config swaps in the
desktop versions of expo modules only when `RESONUS_DESKTOP=1`.

## Layout

- `desktop/src-tauri/src/`: the Rust shell.
  - `audio.rs`: the libmpv engine (one mpv per player).
  - `desktop.rs`: settings, window state, tray, MPRIS.
  - `renderer.rs`: the UPnP/DLNA cast target.
  - `updater.rs`: self-update from releases.
  - `fs.rs`, `db.rs`: file access and SQLite for the web side.
- `desktop/shims/`: desktop replacements for Expo modules (audio, file system, SQLite,
  crypto, media library) and the native-module registry.
- `desktop/runtime/`: desktop-only UI and behaviour (shortcuts, volume, cast bar,
  update bar, settings store, sideways scrolling, repaint and inspect helpers).
- `desktop/vendor/souvlaki/`: the MPRIS library, patched to name the app's
  launcher entry.
- `desktop/metro-desktop.js`: the module aliases for the desktop web build.
- `desktop/selftest.js`: an in-app self-test (`RESONUS_SELFTEST=1`).
- `dist-desktop/`: the generated web bundle (git-ignored).
- `.github/workflows/desktop-*.yml`: the sync and build workflows.

## Known gaps

Server passwords are kept in the webview's storage, not the system keyring.
Self-signed server certificates are not handled. Jellyfin login is untested.
Keyboard hotkeys on KDE, casting and Discord status have not been tried on real
hardware. The newest settings have no translations yet.
The cover address the media widget gets (MPRIS) contains your server login; it
only travels on the local session bus.

## Troubleshooting

- **A grey patch or paint glitches in the window** (NVIDIA on Wayland): the app
  turns off WebKit's DMA-BUF renderer by itself; set
  `WEBKIT_DISABLE_DMABUF_RENDERER=0` to override.
- **Which element is that?** Ctrl+Shift+D prints the elements under the mouse to
  the terminal the app was started from.

## Privacy

Nothing personal is kept in the repository. Your server address, login and
settings live only on your machine, in the app's own data folders
(`~/.local/share/io.github.ResonusDesktop` and `~/.config/io.github.ResonusDesktop`),
and the update token is kept in `desktop.json` there, readable by you alone.
Besides your music server and what the app itself looks up (covers, lyrics),
the desktop part talks to speakers on your local network and, for updates, to
api.github.com. Discord status goes to the Discord app on the same computer.

To share this project, send a friend the Releases page once the repository is
public.

## License

GPL-3.0, like Resonus.
