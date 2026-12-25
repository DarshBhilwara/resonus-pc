{
  description = "Resonus on the Linux desktop";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs = { self, nixpkgs }:
    let
      each = f: nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (s: f nixpkgs.legacyPackages.${s});
      libs = p: with p; [
        webkitgtk_4_1 gtk3 libsoup_3 librsvg openssl dbus mpv-unwrapped alsa-lib sqlite
        libayatana-appindicator glib-networking
      ] ++ (with p.gst_all_1; [ gstreamer gst-plugins-base gst-plugins-good ]);
      # Opened by name while running, so the linker does not know about them.
      opened = p: p.lib.makeLibraryPath [ p.libayatana-appindicator p.mpv-unwrapped ];
      # Tauri's own build step would run pnpm's copy of the page build again.
      noPage = ''--config '{"build":{"beforeBuildCommand":""}}' '';

      package = p: p.rustPlatform.buildRustPackage (final: {
        pname = "resonus-desktop";
        version = (nixpkgs.lib.importJSON ./desktop/src-tauri/tauri.conf.json).version;
        src = self;

        # The hash of everything pnpm downloads; scripts/update.sh renews it.
        pnpmDeps = p.fetchPnpmDeps {
          inherit (final) pname version src;
          fetcherVersion = 4;
          hash = nixpkgs.lib.fileContents ./pnpm-hash;
        };
        cargoRoot = "desktop/src-tauri";
        cargoLock.lockFile = ./desktop/src-tauri/Cargo.lock;

        nativeBuildInputs = with p; [ nodejs_24 pnpm pnpmConfigHook cargo-tauri pkg-config wrapGAppsHook3 copyDesktopItems ];
        buildInputs = libs p;

        env = { CI = "true"; EXPO_OFFLINE = "1"; EXPO_NO_TELEMETRY = "1"; };
        buildPhase = ''
          runHook preBuild
          export HOME=$TMPDIR
          pnpm desktop:web
          (cd desktop && cargo tauri build --no-bundle ${noPage})
          runHook postBuild
        '';
        # Its wrapper around cargo trips over Tauri's --config.
        auditable = false;
        doCheck = false; # scripts/update.sh runs the tests

        installPhase = ''
          runHook preInstall
          install -Dm755 desktop/src-tauri/target/release/resonus-desktop -t $out/bin
          install -Dm644 desktop/src-tauri/icons/icon.png $out/share/icons/hicolor/512x512/apps/resonus-desktop.png
          install -Dm644 desktop/src-tauri/icons/128x128.png $out/share/icons/hicolor/128x128/apps/resonus-desktop.png
          mkdir -p $out/share && echo -n "$version" > $out/share/resonus-version
          runHook postInstall
        '';
        preFixup = ''
          gappsWrapperArgs+=(--prefix LD_LIBRARY_PATH : ${opened p} --suffix PATH : ${p.lib.makeBinPath [ p.xdg-utils ]})
        '';

        desktopItems = [ (p.makeDesktopItem {
          name = "resonus-desktop";
          desktopName = "Resonus";
          comment = "Music player for your self-hosted server";
          exec = "resonus-desktop";
          icon = "resonus-desktop";
          categories = [ "AudioVideo" "Audio" "Player" ];
        }) ];

        meta = {
          description = "Resonus, the music player for self-hosted servers, on the desktop";
          homepage = "https://github.com/juananzzz/resonus";
          license = nixpkgs.lib.licenses.gpl3Plus;
          mainProgram = "resonus-desktop";
          platforms = nixpkgs.lib.platforms.linux;
        };
      });
    in {
      packages = each (p: { default = package p; });

      nixosModules.default = { config, lib, pkgs, ... }:
        let
          cfg = config.programs.resonus;
          app = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
          # Starts the release the updater built, while it is newer than this one.
          launcher = pkgs.writeShellScriptBin "resonus-desktop" ''
            latest="''${XDG_STATE_HOME:-$HOME/.local/state}/resonus/latest"
            if [ -x "$latest/bin/resonus-desktop" ] && [ -r "$latest/share/resonus-version" ]; then
              newest=$(printf '%s\n' "${app.version}" "$(${pkgs.coreutils}/bin/cat "$latest/share/resonus-version")" | ${pkgs.coreutils}/bin/sort -V | ${pkgs.coreutils}/bin/tail -1)
              [ "$newest" = "${app.version}" ] || exec "$latest/bin/resonus-desktop" "$@"
            fi
            exec ${app}/bin/resonus-desktop "$@"
          '';
        in {
          options.programs.resonus = {
            openFirewall = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = ''
                Open the ports casting needs, on every network this computer joins:
                the phone finding and driving this PC (UDP 1900, TCP 49494), and this
                PC finding speakers (UDP 49495).
              '';
            };
            autoUpdate = lib.mkOption {
              type = lib.types.bool;
              default = false;
              description = ''
                Once a day, build the newest release in the background, as the user
                who is logged in, and start that one from then on. It is compiled on
                this computer, which takes some minutes per release.
              '';
            };
          };
          config = {
            environment.systemPackages = [ app ] ++ lib.optional cfg.autoUpdate (lib.hiPrio launcher);
            networking.firewall = lib.mkIf cfg.openFirewall {
              allowedTCPPorts = [ 49494 ];
              allowedUDPPorts = [ 1900 49495 ];
            };
            systemd.user = lib.mkIf cfg.autoUpdate {
              services.resonus-update = {
                description = "Build the newest Resonus for PC";
                path = [ config.nix.package pkgs.git pkgs.curl pkgs.jq pkgs.coreutils pkgs.libnotify ];
                environment.INSTALLED = app.version;
                script = builtins.readFile ./nix-update.sh;
                serviceConfig = { Type = "oneshot"; Nice = 19; IOSchedulingClass = "idle"; };
              };
              timers.resonus-update = {
                wantedBy = [ "timers.target" ];
                timerConfig = { OnCalendar = "daily"; Persistent = true; RandomizedDelaySec = "20m"; };
              };
            };
          };
        };

      devShells = each (p: {
        default = p.mkShell {
          nativeBuildInputs = with p; [ nodejs_24 pnpm cargo-tauri cargo rustc rustfmt clippy pkg-config wrapGAppsHook3 ];
          buildInputs = libs p;
          LD_LIBRARY_PATH = "${opened p}:${p.lib.makeLibraryPath [ p.xz p.stdenv.cc.cc.lib ]}";
        };
      });
    };
}
