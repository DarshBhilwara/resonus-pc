//! Updates from this app's own releases on GitHub.
//!
//! The build workflow tags each build `desktop-<run number>` and puts the
//! AppImage and the Windows installer on the release; the number is compiled into the app as
//! `RESONUS_BUILD`. An app built by hand has no number and does not update.
//! Any release can be installed, an older one too: it replaces the running
//! AppImage file and starts the new one. A public repository needs nothing
//! else; for a private one Settings takes a token that can read it.
//!
//! On Windows the installer of that version is run instead: it replaces the
//! installed app and starts it.

use std::{io::Write, path::PathBuf, process::Command};
#[cfg(unix)]
use std::os::unix::{fs::PermissionsExt, process::CommandExt};

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::AppHandle;

/// The repository the build came from (`owner/name`), set by the build workflow
/// from `github.repository`. A build made by hand has none and does not update,
/// so no one's name is written into the source.
const REPO: Option<&str> = option_env!("RESONUS_REPO");
const HAND_MADE: &str = "This build was made by hand and does not update";
/// In the notes of every release that can install other versions by itself (the
/// build workflow writes it). Older ones cannot find their way back.
const MARK: &str = "can-switch-versions";

fn current_build() -> Option<u64> {
    option_env!("RESONUS_BUILD").and_then(|v| v.parse().ok())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    build: u64,
    /// The day it was made, "2026-12-13".
    date: String,
    /// The Resonus version inside it, from the file's name ("0.8.13").
    app: String,
    asset_id: u64,
    size: u64,
    /// From this one the app can change to another version again.
    can_switch: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// This build's number; None for a build made by hand.
    current: Option<u64>,
    /// Newest first.
    versions: Vec<Version>,
    /// Where the app is an AppImage that can replace itself.
    can_install: bool,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Resonus Desktop")
        .build()
        .map_err(|e| e.to_string())
}

async fn get(path: &str, token: &str, accept: &str) -> Result<reqwest::Response, String> {
    let repo = REPO.ok_or(HAND_MADE)?;
    let mut req = client()?
        .get(format!("https://api.github.com/repos/{repo}/{path}"))
        .header("Accept", accept);
    if !token.trim().is_empty() {
        req = req.bearer_auth(token.trim());
    }
    let res = req.send().await.map_err(|_| "GitHub could not be reached".to_string())?;
    match res.status().as_u16() {
        200..=299 => Ok(res),
        401 => Err("The token is not valid any more".into()),
        404 => Err("The updates are private: this needs a token that can read them".into()),
        403 | 429 => Err("GitHub asks to wait a while before looking again".into()),
        _ => Err(format!("GitHub answered {}", res.status())),
    }
}

/// How this system's file on a release ends.
const FILE: &str = if cfg!(windows) { "-setup.exe" } else { ".AppImage" };

/// The app's own file, where it can replace itself.
fn own_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        // Installed, and not a bare build: the installer leaves this beside it.
        std::env::current_exe().ok().filter(|p| p.with_file_name("uninstall.exe").exists())
    }
    #[cfg(unix)]
    {
        std::env::var_os("APPIMAGE").map(PathBuf::from)
    }
}

fn asset_of(release: &Value) -> Option<&Value> {
    release["assets"].as_array()?.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(FILE)))
}

fn version(release: &Value) -> Option<Version> {
    let asset = asset_of(release)?;
    Some(Version {
        build: release["tag_name"].as_str()?.strip_prefix("desktop-")?.parse().ok()?,
        date: release["published_at"].as_str()?.get(..10)?.into(),
        // "Resonus.Desktop_0.8.11_amd64.AppImage"
        app: asset["name"].as_str()?.split('_').nth(1).unwrap_or_default().into(),
        asset_id: asset["id"].as_u64()?,
        size: asset["size"].as_u64()?,
        can_switch: release["body"].as_str().is_some_and(|b| b.contains(MARK)),
    })
}

#[tauri::command]
pub async fn updater_versions(token: String) -> Result<UpdateInfo, String> {
    // shortcut: the newest 30 only, ask for the next page when somebody misses one.
    let res = get("releases?per_page=30", &token, "application/vnd.github+json").await?;
    let list: Vec<Value> = serde_json::from_str(&res.text().await.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut versions: Vec<Version> = list.iter().filter_map(version).collect();
    versions.sort_by_key(|v| std::cmp::Reverse(v.build));
    Ok(UpdateInfo { current: current_build(), versions, can_install: own_path().is_some() })
}

/// Downloads a version, checks it against what GitHub says it is, puts it in
/// the place of this one and starts it.
#[tauri::command]
pub async fn updater_install(app: AppHandle, token: String, asset_id: u64) -> Result<(), String> {
    let target = own_path().ok_or("Only an installed app can update itself")?;
    let path = format!("releases/assets/{asset_id}");
    let res = get(&path, &token, "application/vnd.github+json").await?;
    let asset: Value = serde_json::from_str(&res.text().await.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;

    // Beside the AppImage, to be renamed over it; on Windows the installer is
    // run from the temporary folder.
    let tmp = if cfg!(windows) {
        std::env::temp_dir().join("Resonus-Desktop-setup.exe")
    } else {
        target.with_extension("update")
    };
    let done = download(&path, &token, &tmp, &asset).await;
    if done.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    done?;
    replace(&tmp, &target)?;
    app.exit(0);
    Ok(())
}

/// Passive, an update, and start the app afterwards: what the installer is told.
/// It waits for this process to be gone by itself.
#[cfg(windows)]
fn replace(setup: &PathBuf, _target: &PathBuf) -> Result<(), String> {
    Command::new(setup).args(["/P", "/R", "/UPDATE"]).spawn().map(drop).map_err(|e| e.to_string())
}

#[cfg(unix)]
fn replace(tmp: &PathBuf, target: &PathBuf) -> Result<(), String> {
    // Renaming over a running file is allowed on Linux: it keeps running from
    // the old inode, and the next start gets the new one.
    std::fs::rename(tmp, target).map_err(|e| e.to_string())?;
    restart(target)
}

#[cfg(unix)]
/// Starts the app at `target` once this process is gone. Under systemd it gets a
/// unit of its own: a desktop that runs each app as a service (autostart does)
/// ends the children along with it, and a new unit also starts without this
/// AppImage's environment. Elsewhere a shell of its own process group waits.
fn restart(target: &PathBuf) -> Result<(), String> {
    let wait = r#"while kill -0 "$1" 2>/dev/null; do sleep 0.2; done; exec "$0""#;
    let shell = |mut cmd: Command| {
        cmd.arg("/bin/sh").arg("-c").arg(wait).arg(target).arg(std::process::id().to_string());
        cmd
    };
    let mut unit = Command::new("systemd-run");
    unit.args(["--user", "--collect", "--quiet", "--"]);
    if shell(unit).status().is_ok_and(|s| s.success()) {
        return Ok(());
    }
    let mut alone = Command::new("/usr/bin/env");
    alone.process_group(0);
    shell(alone).spawn().map(drop).map_err(|e| e.to_string())
}

async fn download(path: &str, token: &str, tmp: &PathBuf, asset: &Value) -> Result<(), String> {
    let mut res = get(path, token, "application/octet-stream").await?;
    let mut file = std::fs::File::create(tmp).map_err(|e| format!("The app's folder cannot be written to: {e}"))?;
    let mut size = 0u64;
    let mut hash = Sha256::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "The download was cut off")? {
        size += chunk.len() as u64;
        hash.update(&chunk);
        file.write_all(&chunk).map_err(|e| e.to_string())?;
    }
    file.sync_all().map_err(|e| e.to_string())?;
    let hash: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    let same = match asset["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")) {
        Some(d) => d == hash,
        None => true,
    };
    if asset["size"].as_u64() != Some(size) || !same {
        return Err("The download was damaged, nothing was changed".into());
    }
    #[cfg(unix)]
    std::fs::set_permissions(tmp, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_a_release() {
        let name = if cfg!(windows) { "Resonus.Desktop_0.8.11_x64-setup.exe" } else { "Resonus.Desktop_0.8.11_amd64.AppImage" };
        let asset = json!({ "id": 7, "size": 5, "name": name });
        let v = version(&json!({
            "tag_name": "desktop-25", "published_at": "2026-12-13T15:30:35Z",
            "body": "Built from abc", "assets": [{ "id": 1, "size": 1, "name": "x.txt" }, asset],
        }))
        .unwrap();
        assert_eq!((v.build, v.date.as_str(), v.app.as_str(), v.asset_id, v.can_switch), (25, "2026-12-13", "0.8.11", 7, false));
    }

    #[test]
    fn passes_over_what_is_not_a_build() {
        assert!(version(&json!({ "tag_name": "v1", "published_at": "2026-12-13T", "assets": [] })).is_none());
        assert!(version(&json!({ "tag_name": "desktop-3", "published_at": "2026-12-13T", "assets": [] })).is_none());
    }
}
