FROM fedora:42
RUN dnf install -y -q xorg-x11-server-Xvfb xdotool ImageMagick dbus-daemon pulseaudio pulseaudio-utils fuse3 dejavu-sans-fonts ca-certificates \
  python3 procps-ng alsa-lib pipewire-libs mesa-libGL mesa-libEGL mesa-libgbm libglvnd-gles fontconfig harfbuzz fribidi --allowerasing >/dev/null
