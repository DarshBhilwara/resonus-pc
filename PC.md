# Resonus on this PC

The Android app's own screens and code, in a window. Built on
[Resonus](https://github.com/juananzzz/resonus) and the
[Resonus Desktop](https://github.com/Jurry0503/resonus-desktop) shell (GPL-3.0, like both).

## Install

Only the app:

    nix profile install /home/darsh/projects/resonus-pc

Or in the NixOS config, which also opens the firewall for casting from the phone:

    # flake.nix
    inputs.resonus.url = "git+file:///home/darsh/projects/resonus-pc";
    # in the modules list
    inputs.resonus.nixosModules.default

## Update

    scripts/update.sh

Merges the newest Resonus and desktop shell, runs the tests and builds. If any
of it fails, everything goes back to how it was. Then install it:

    nix profile upgrade resonus-pc
    # or, with the NixOS config: nix flake update resonus, and rebuild

## What differs from Resonus Desktop

- Its additions to the phone's Home and lists (DJ, quality tags, weekly
  discovery) start switched off; they are in Settings, under Home & tabs and Appearance.
- The progress bar is the Android one.
- "Remote only" in a Jam shows whether the Jam is playing.
