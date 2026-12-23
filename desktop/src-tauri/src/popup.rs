//! The song popup: a desktop notification at a change of song. The page asks
//! for it (runtime/Extras.tsx), so it follows what the player shows.

#[cfg(target_os = "linux")]
use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, Manager};
#[cfg(target_os = "linux")]
use zbus::zvariant::Value;

/// The notification on screen, so the next song takes its place.
#[derive(Default)]
pub struct Popup(Mutex<u32>);

/// Notification bodies are read as markup.
#[cfg(target_os = "linux")]
fn plain(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

#[tauri::command]
pub async fn song_popup(app: AppHandle, title: String, body: String, cover: String) -> Result<(), String> {
    let e = |e: &dyn std::fmt::Display| e.to_string();
    // The cover has to be a file. Without one the app's icon stands in.
    let mut image = String::from("resonus-desktop");
    if cover.starts_with("http") {
        let dir = app.path().app_cache_dir().map_err(|x| e(&x))?;
        let file = dir.join("popup-cover");
        let got = async {
            let res = reqwest::get(&cover).await.ok()?.error_for_status().ok()?;
            std::fs::write(&file, res.bytes().await.ok()?).ok()
        };
        if tokio::time::timeout(std::time::Duration::from_secs(3), got).await.ok().flatten().is_some() {
            image = file.to_string_lossy().into_owned();
        }
    }
    show(app, title, body, image).await
}

#[cfg(windows)]
async fn show(app: AppHandle, title: String, body: String, image: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        // One at a time, the newest: the lock keeps two songs from crossing.
        let popup = app.state::<Popup>();
        let _one = popup.0.lock().unwrap();
        let mut note = notify_rust::Notification::new();
        // The name the installer gave the Start menu entry.
        note.app_id(&app.config().identifier).summary(&title).body(&body);
        if image != "resonus-desktop" {
            note.image_path(&image);
        }
        note.show().map(drop).map_err(|x| x.to_string())
    })
    .await
    .map_err(|x| x.to_string())?
}

#[cfg(target_os = "linux")]
async fn show(app: AppHandle, title: String, body: String, image: String) -> Result<(), String> {
    let e = |e: &dyn std::fmt::Display| e.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let popup = app.state::<Popup>();
        let mut last = popup.0.lock().unwrap();
        let hints: HashMap<&str, Value> = HashMap::from([
            ("image-path", image.as_str().into()),
            ("desktop-entry", "resonus-desktop".into()),
            // Not kept in the history of notifications, and without a sound.
            ("transient", true.into()),
            ("suppress-sound", true.into()),
            ("urgency", 0u8.into()),
        ]);
        let bus = zbus::blocking::Connection::session().map_err(|x| e(&x))?;
        *last = bus
            .call_method(
                Some("org.freedesktop.Notifications"),
                "/org/freedesktop/Notifications",
                Some("org.freedesktop.Notifications"),
                "Notify",
                &("Resonus Desktop", *last, "resonus-desktop", &title, plain(&body), [""; 0].as_slice(), hints, 4000i32),
            )
            .and_then(|m| m.body().deserialize())
            .map_err(|x| e(&x))?;
        Ok(())
    })
    .await
    .map_err(|x| x.to_string())?
}
