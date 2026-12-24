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
WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm desktop:build --bundles appimage
RUN mkdir /out && cp desktop/src-tauri/target/release/bundle/appimage/*.AppImage /out/

FROM scratch
COPY --from=build /out/ /
