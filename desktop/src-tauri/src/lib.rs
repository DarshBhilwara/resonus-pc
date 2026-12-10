// Resonus Desktop: Tauri shell around the Expo web build.
// Native features that Resonus has as Expo modules on Android (audio engine,
// casting, Discord, MPRIS, ...) live in Rust modules next to this file and are
// reached from JS through `src/desktop/` shims. See desktop/README.md.

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Resonus Desktop");
}
