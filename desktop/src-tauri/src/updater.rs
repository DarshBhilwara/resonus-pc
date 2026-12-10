//! Updates from this app's own releases on GitHub.
//!
//! The repository is private, so asking for its releases takes a token (a
//! fine-grained one with read-only access to its contents, pasted into
//! Settings). The build workflow tags each build `desktop-<run number>` and puts
//! the AppImage on the release; the number is compiled into the app as
//! `RESONUS_BUILD`. An app built by hand has no number and does not update.
//! Installing replaces the running AppImage file and starts the new one.

use std::{io::Write, os::unix::fs::PermissionsExt, path::PathBuf};

use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

/// The repository the build came from (`owner/name`), set by the build workflow
/// from `github.repository`. A build made by hand has none and does not update,
/// so no one's name is written into the source.
const REPO: Option<&str> = option_env!("RESONUS_REPO");

fn current_build() -> Option<u64> {
    option_env!("RESONUS_BUILD").and_then(|v| v.parse().ok())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// This build's number; None for a build made by hand.
    current: Option<u64>,
    latest: Option<u64>,
    available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    asset_id: Option<u64>,
    /// Where the app is an AppImage that can replace itself.
    can_install: bool,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Resonus Desktop")
        .build()
        .map_err(|e| e.to_string())
}

fn appimage_path() -> Option<PathBuf> {
    std::env::var_os("APPIMAGE").map(PathBuf::from)
}

#[tauri::command]
pub async fn updater_check(token: String) -> Result<UpdateInfo, String> {
    let Some(repo) = REPO else { return Err("This build was made by hand and does not update".into()) };
    if token.trim().is_empty() {
        return Err("Add a token first".into());
    }
    let res = client()?
        .get(format!("https://api.github.com/repos/{repo}/releases/latest"))
        .bearer_auth(token.trim())
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        // No release yet, or the token cannot see the repository.
        return Err("No release found (or the token cannot read the repository)".into());
    }
    if !status.is_success() {
        return Err(format!("GitHub answered {status}"));
    }
    let text = res.text().await.map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let latest = v["tag_name"].as_str().and_then(|t| t.strip_prefix("desktop-")).and_then(|n| n.parse::<u64>().ok());
    let asset_id = v["assets"]
        .as_array()
        .and_then(|a| a.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(".AppImage"))))
        .and_then(|a| a["id"].as_u64());
    let current = if REPO.is_some() { current_build() } else { None };
    Ok(UpdateInfo {
        current,
        latest,
        available: matches!((current, latest, asset_id), (Some(c), Some(l), Some(_)) if l > c),
        asset_id,
        can_install: appimage_path().is_some(),
    })
}

#[tauri::command]
pub async fn updater_install(app: AppHandle, token: String, asset_id: u64) -> Result<(), String> {
    let repo = REPO.ok_or("This build was made by hand and does not update")?;
    let target = appimage_path().ok_or("Only an AppImage can update itself")?;
    let tmp = target.with_extension("update");
    let mut res = client()?
        .get(format!("https://api.github.com/repos/{repo}/releases/assets/{asset_id}"))
        .bearer_auth(token.trim())
        .header("Accept", "application/octet-stream")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Download failed: {}", res.status()));
    }
    let mut file = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    let mut size = 0u64;
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        size += chunk.len() as u64;
        file.write_all(&chunk).map_err(|e| e.to_string())?;
    }
    drop(file);
    // An AppImage is tens of megabytes; anything small is an error page.
    if size < 10_000_000 {
        let _ = std::fs::remove_file(&tmp);
        return Err("The download was incomplete".into());
    }
    std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
    // Renaming over a running file is allowed on Linux: it keeps running from
    // the old inode, and the next start gets the new one.
    std::fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    std::process::Command::new(&target).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}
