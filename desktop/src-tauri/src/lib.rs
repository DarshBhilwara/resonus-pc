// Resonus Desktop: Tauri shell around the Expo web build.
// Native features that Resonus has as Expo modules on Android (audio engine,
// casting, Discord, MPRIS, ...) live in Rust modules next to this file and are
// reached from JS through the shims in `desktop/shims/`. See desktop/README.md.

mod db;
mod fs;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        // Server requests go through Rust: the page's origin is tauri://localhost,
        // and a Navidrome or Jellyfin server does not send CORS headers for it.
        .plugin(tauri_plugin_http::init())
        .register_uri_scheme_protocol("rfs", |_ctx, req| fs::handle_protocol(req))
        .manage(fs::Downloads::default())
        .manage(db::Dbs::default())
        .invoke_handler(tauri::generate_handler![
            fs::fs_download,
            fs::fs_download_cancel,
            fs::debug_log,
            db::db_open,
            db::db_close,
            db::db_exec,
            db::db_run,
            db::db_query
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // The shims need the app's folders synchronously, before any page
            // script runs (`documentDirectory` is a constant in expo-file-system).
            let doc = app.path().app_data_dir()?;
            let cache = app.path().app_cache_dir()?;
            std::fs::create_dir_all(&doc)?;
            std::fs::create_dir_all(&cache)?;
            let mut script = format!(
                "window.__RESONUS__ = {};",
                serde_json::json!({
                    "documentDir": format!("{}/", doc.display()),
                    "cacheDir": format!("{}/", cache.display()),
                })
            );
            // RESONUS_SELFTEST=1 runs desktop/selftest.js in the page and prints
            // its results to the terminal. Development aid only.
            if std::env::var_os("RESONUS_SELFTEST").is_some() {
                script.push_str(include_str!("../../selftest.js"));
            }

            tauri::WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
                .initialization_script(script)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Resonus Desktop");
}
