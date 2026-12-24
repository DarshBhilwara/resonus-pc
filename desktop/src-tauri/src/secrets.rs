//! The logins, in the desktop's keyring (Secret Service: GNOME Keyring,
//! KWallet, KeePassXC), as Android keeps them in its KeyStore.
//!
//! Without a keyring they go to a file only this user can read. A list of what
//! was put in the keyring is kept beside it, so a keyring that is locked or
//! missing one day is an error and not "nobody is signed in", which the app
//! would then save over the logins.

use std::{collections::BTreeMap, fs, path::PathBuf, sync::Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const SERVICE: &str = "io.github.ResonusDesktop";
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    /// Keys whose value is in the keyring.
    keyring: Vec<String>,
    /// Values with no keyring to go to.
    plain: BTreeMap<String, String>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("logins.json"))
}

fn read(path: &PathBuf) -> Result<Kept, String> {
    match fs::read_to_string(path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Kept::default()),
        Err(e) => Err(e.to_string()),
    }
}

/// Private from the moment it exists, and never half written.
fn write(path: &PathBuf, kept: &Kept) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("tmp");
    let _ = fs::remove_file(&tmp);
    let mut open = fs::OpenOptions::new();
    open.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    let mut f = open.open(&tmp).map_err(|e| e.to_string())?;
    f.write_all(serde_json::to_string(kept).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn entry(key: &str) -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new(SERVICE, key)
}

fn get(app: &AppHandle, key: &str) -> Result<Option<String>, String> {
    let kept = read(&file(app)?)?;
    if let Some(v) = kept.plain.get(key) {
        // Moves to the keyring if there is one by now; if not, it stays here.
        let _ = set(app, key, v);
        return Ok(Some(v.clone()));
    }
    if !kept.keyring.iter().any(|k| k == key) {
        return Ok(None);
    }
    match entry(key).and_then(|e| e.get_password()) {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("The keyring could not be read: {e}")),
    }
}

fn set(app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
    let path = file(app)?;
    let mut kept = read(&path)?;
    match entry(key).and_then(|e| e.set_password(value)) {
        Ok(()) => {
            kept.plain.remove(key);
            if !kept.keyring.iter().any(|k| k == key) {
                kept.keyring.push(key.into());
            }
        }
        Err(e) => {
            log::warn!("no keyring, the login goes to a private file: {e}");
            kept.keyring.retain(|k| k != key);
            kept.plain.insert(key.into(), value.into());
        }
    }
    write(&path, &kept)
}

fn delete(app: &AppHandle, key: &str) -> Result<(), String> {
    let path = file(app)?;
    let mut kept = read(&path)?;
    if kept.keyring.iter().any(|k| k == key) {
        let _ = entry(key).and_then(|e| e.delete_credential());
    }
    kept.keyring.retain(|k| k != key);
    kept.plain.remove(key);
    write(&path, &kept)
}

/// The keyring may ask for its password, so never on the window's thread; and
/// one at a time, as each rewrites the same file.
async fn run<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _one = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
        f()
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn secret_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    run(move || get(&app, &key)).await
}
#[tauri::command]
pub async fn secret_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    run(move || set(&app, &key, &value)).await
}
#[tauri::command]
pub async fn secret_delete(app: AppHandle, key: String) -> Result<(), String> {
    run(move || delete(&app, &key)).await
}
