{
  description = "Resonus on the Linux desktop";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      each = f: nixpkgs.lib.genAttrs systems (s: f nixpkgs.legacyPackages.${s});
      libs = p: with p; [
        webkitgtk_4_1 gtk3 libsoup_3 librsvg openssl dbus mpv-unwrapped alsa-lib
        libayatana-appindicator glib-networking
      ] ++ (with p.gst_all_1; [ gstreamer gst-plugins-base gst-plugins-good ]);
    in {
      devShells = each (p: {
        default = p.mkShell {
          nativeBuildInputs = with p; [ nodejs_24 pnpm cargo rustc rustfmt clippy pkg-config wrapGAppsHook3 ];
          buildInputs = libs p;
          # Tauri opens the tray library by name.
          LD_LIBRARY_PATH = p.lib.makeLibraryPath [ p.libayatana-appindicator p.mpv-unwrapped ];
        };
      });
    };
}
