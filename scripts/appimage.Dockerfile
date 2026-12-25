# Builds the AppImage. On Ubuntu 24.04 because an AppImage runs on systems as new
# as the one it was built on, or newer, and the sound needs mpv 0.35 or later.
FROM ubuntu:24.04 AS build
ENV DEBIAN_FRONTEND=noninteractive CI=true EXPO_NO_TELEMETRY=1 APPIMAGE_EXTRACT_AND_RUN=1
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git xz-utils build-essential pkg-config file patchelf xdg-utils desktop-file-utils \
      libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libmpv-dev \
      libssl-dev libdbus-1-dev libasound2-dev gstreamer1.0-plugins-base gstreamer1.0-plugins-good
RUN curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt-get install -y nodejs && npm i -g pnpm@12.9.0
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.0
ENV PATH=/root/.cargo/bin:$PATH
# Tauri's own packaging tools are AppImages. Where the host's kernel hands those
# to a helper (NixOS's programs.appimage.binfmt), the helper is not in here: with
# the mark it looks for blanked they start as the plain programs they are.
# Fetched here, with retries: a download that stalls during the build ends it.
RUN T=/root/.cache/tauri && B=https://github.com/tauri-apps/binary-releases/releases/download \
 && mkdir -p $T/linuxdeploy-07333c6-x86_64 $T/linuxdeploy-plugin-appimage-x86_64 \
 && curl -fsSL --retry 5 --retry-all-errors -o $T/linuxdeploy-07333c6-x86_64/linuxdeploy-07333c6-x86_64.AppImage $B/linuxdeploy-07333c6/linuxdeploy-x86_64.AppImage \
 && curl -fsSL --retry 5 --retry-all-errors -o $T/linuxdeploy-plugin-appimage-x86_64/linuxdeploy-plugin-appimage.AppImage https://github.com/linuxdeploy/linuxdeploy-plugin-appimage/releases/download/continuous/linuxdeploy-plugin-appimage-x86_64.AppImage \
 && curl -fsSL --retry 5 --retry-all-errors -o $T/AppRun-x86_64 $B/apprun-old/AppRun-x86_64 && chmod 755 $T/AppRun-x86_64 \
 && for f in $T/*/*.AppImage; do printf '\0\0\0' | dd of=$f bs=1 seek=8 conv=notrunc status=none; chmod 755 $f; done
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile
# mpv needs these and the packaging tool leaves them to the system, which on some
# has none: without them the app would not open there.
RUN pnpm desktop:build --bundles appimage --verbose --config ../scripts/appimage.json
RUN mkdir /out && cp desktop/src-tauri/target/release/bundle/appimage/*.AppImage /out/

FROM scratch
COPY --from=build /out/ /
