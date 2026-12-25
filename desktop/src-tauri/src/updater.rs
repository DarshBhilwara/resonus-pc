//! Updates from this app's own releases on GitHub.
//!
//! A release is tagged with its version, `v0.8.14-pc.1`: the Resonus inside and
//! which of ours on top of it. The AppImage downloads a newer one, checks it
//! against the hash GitHub gives, and takes the place of its own file; it is
//! what starts next time. Installed any other way (Nix, by hand) it only says
//! that there is one.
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

/// Where the releases are. A fork sets its own when building.
const REPO: &str = match option_env!("RESONUS_REPO") {
    Some(repo) => repo,
    None => "darshbhilwara/resonus-pc",
};

/// A version as a number that grows with it: "0.8.14-pc.2" is 8014002.
fn rank(version: &str) -> Option<u64> {
    let (resonus, ours) = version.split_once("-pc.")?;
    let mut n = 0u64;
    let mut parts = 0;
    for p in resonus.split('.').chain([ours]) {
        n = n * 1000 + p.parse::<u64>().ok().filter(|p| *p < 1000)?;
        parts += 1;
    }
    (parts == 4).then_some(n)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Version {
    build: u64,
    /// The day it was made, "2026-12-13".
    date: String,
    /// "0.8.14-pc.1".
    app: String,
    asset_id: u64,
    size: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    current: Option<u64>,
    /// This version, by name.
    name: &'static str,
    /// Newest first.
    versions: Vec<Version>,
    /// Where the app is an AppImage that can replace itself.
    can_install: bool,
    /// Installed by Nix, which is who updates it.
    nix: bool,
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Resonus Desktop")
        .build()
        .map_err(|e| e.to_string())
}

async fn get(path: &str, token: &str, accept: &str) -> Result<reqwest::Response, String> {
    let mut req = client()?
        .get(format!("https://api.github.com/repos/{REPO}/{path}"))
        .header("Accept", accept);
    if !token.trim().is_empty() {
        req = req.bearer_auth(token.trim());
    }
    let res = req.send().await.map_err(|_| "GitHub could not be reached".to_string())?;
    match res.status().as_u16() {
        200..=299 => Ok(res),
        401 => Err("The token is not valid any more".into()),
        404 => Err("There is nothing published yet".into()),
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
    if release["draft"] == true || release["prerelease"] == true {
        return None;
    }
    let asset = asset_of(release)?;
    let name = release["tag_name"].as_str()?.strip_prefix('v')?;
    Some(Version {
        build: rank(name)?,
        date: release["published_at"].as_str()?.get(..10)?.into(),
        app: name.into(),
        asset_id: asset["id"].as_u64()?,
        size: asset["size"].as_u64()?,
    })
}

#[tauri::command]
pub async fn updater_versions(token: String) -> Result<UpdateInfo, String> {
    // shortcut: the newest 30 only, ask for the next page when somebody misses one.
    let res = get("releases?per_page=30", &token, "application/vnd.github+json").await?;
    let list: Vec<Value> = serde_json::from_str(&res.text().await.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut versions: Vec<Version> = list.iter().filter_map(version).collect();
    versions.sort_by_key(|v| std::cmp::Reverse(v.build));
    let nix = std::env::current_exe().is_ok_and(|p| p.starts_with("/nix/store"));
    let name = env!("CARGO_PKG_VERSION");
    Ok(UpdateInfo { current: rank(name), name, versions, can_install: own_path().is_some(), nix })
}

/// Downloads a version, checks it against what GitHub says it is, puts it in
/// the place of this one, and starts it if asked to. Not started, it is what
/// opens the next time.
#[tauri::command]
pub async fn updater_install(app: AppHandle, token: String, asset_id: u64, start: bool) -> Result<(), String> {
    static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = BUSY.try_lock().map_err(|_| "An update is already on its way")?;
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
    // The Windows installer closes the app to do its work.
    if start || cfg!(windows) {
        replace(&tmp, &target)?;
        app.exit(0);
    } else {
        std::fs::rename(&tmp, &target).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Closes this one and opens the version that took its place.
#[tauri::command]
pub fn updater_restart(app: AppHandle) -> Result<(), String> {
    #[cfg(unix)]
    restart(&own_path().ok_or("Only an installed app can restart itself")?)?;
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
        // Without one there is no telling what this is.
        None => false,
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
    fn versions_grow() {
        let order = ["0.8.13-pc.4", "0.8.14-pc.1", "0.8.14-pc.2", "0.8.14-pc.10", "0.9.0-pc.1", "1.0.0-pc.1"];
        let ranks: Vec<u64> = order.iter().map(|v| rank(v).unwrap()).collect();
        assert!(ranks.windows(2).all(|w| w[0] < w[1]), "{ranks:?}");
        for bad in ["0.8.14", "desktop-3", "0.8-pc.1", "0.8.14-pc.x", "0.8.1400-pc.1"] {
            assert_eq!(rank(bad), None, "{bad}");
        }
        assert!(rank(env!("CARGO_PKG_VERSION")).is_some());
    }

    #[test]
    fn reads_a_release() {
        let name = if cfg!(windows) { "x-setup.exe" } else { "Resonus-PC-0.8.14-pc.2-x86_64.AppImage" };
        let release = |draft: bool| {
            json!({
                "tag_name": "v0.8.14-pc.2", "published_at": "2026-12-26T15:30:35Z", "draft": draft,
                "assets": [{ "id": 1, "size": 1, "name": "x.sha256" }, { "id": 7, "size": 5, "name": name }],
            })
        };
        let v = version(&release(false)).unwrap();
        assert_eq!((v.build, v.date.as_str(), v.app.as_str(), v.asset_id), (8014002, "2026-12-26", "0.8.14-pc.2", 7));
        assert!(version(&release(true)).is_none());
    }

    #[test]
    fn passes_over_what_is_not_a_build() {
        assert!(version(&json!({ "tag_name": "v1", "published_at": "2026-12-13T", "assets": [] })).is_none());
        assert!(version(&json!({ "tag_name": "v0.8.14-pc.1", "published_at": "2026-12-13T", "assets": [] })).is_none());
    }
}
