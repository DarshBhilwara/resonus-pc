FROM ubuntu:24.04
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
  xvfb xdotool imagemagick dbus dbus-x11 pulseaudio pulseaudio-utils fuse3 fonts-dejavu-core ca-certificates python3 procps \
  libasound2t64 shared-mime-info libgl1 libegl1 libgles2 libgbm1 libfontconfig1 libharfbuzz0b libfribidi0 \
  libx11-xcb1 libxcb-dri3-0 libpipewire-0.3-0t64 >/dev/null
