//! What the page may touch on disk.
//!
//! Android gives an app its own folders and the ones the user picks, and
//! nothing else. The same here: the app's data and cache, the Music folder (to
//! read), and folders chosen in the system's own dialog. The page has no way to
//! add to the list, so a mistake in it, or text from a server that got into it,
//! cannot reach the rest of the computer.

use std::{
    fs,
    path::{Component, Path, PathBuf},
    sync::RwLock,
};

use tauri::{AppHandle, Manager};

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum May {
    /// Read and list.
    Read,
    /// Also write, and delete single files.
    Write,
    /// Also delete whole folders: the app's own.
    Own,
}

static ROOTS: RwLock<Vec<(PathBuf, May)>> = RwLock::new(Vec::new());

fn store(app: &AppHandle) -> Option<PathBuf> {
    // Out of the page's reach: the config folder is not one of its own.
    app.path().app_config_dir().ok().map(|d| d.join("folders.json"))
}

pub fn init(app: &AppHandle) {
    let mut roots = Vec::new();
    for dir in [app.path().app_data_dir(), app.path().app_cache_dir()].into_iter().flatten() {
        roots.push((dir, May::Own));
    }
    if let Ok(music) = app.path().audio_dir() {
        roots.push((music, May::Read));
    }
    if let Some(picked) = store(app).and_then(|f| fs::read_to_string(f).ok()) {
        let picked: Vec<PathBuf> = serde_json::from_str(&picked).unwrap_or_default();
        roots.extend(picked.into_iter().map(|p| (p, May::Write)));
    }
    // The self-test plays files its caller names.
    if std::env::var_os("RESONUS_SELFTEST").is_some() {
        if let Some(dir) = std::env::var_os("RESONUS_SELFTEST_AUDIO") {
            roots.push((PathBuf::from(dir), May::Read));
        }
    }
    *ROOTS.write().unwrap() = roots;
}

/// A folder the user chose in the system's dialog.
pub fn grant(app: &AppHandle, dir: &Path) {
    let mut roots = ROOTS.write().unwrap();
    if !roots.iter().any(|(r, m)| r == dir && *m >= May::Write) {
        roots.push((dir.to_path_buf(), May::Write));
    }
    let picked: Vec<&PathBuf> = roots.iter().filter(|(_, m)| *m == May::Write).map(|(r, _)| r).collect();
    if let (Some(file), Ok(text)) = (store(app), serde_json::to_string(&picked)) {
        let _ = fs::write(file, text);
    }
}

fn allowed(roots: &[(PathBuf, May)], path: &Path, may: May) -> bool {
    // `..` is refused rather than worked out. Links inside a folder are the
    // user's own doing (the page cannot make one), so they are followed.
    path.is_absolute()
        && !path.components().any(|c| matches!(c, Component::ParentDir))
        && roots.iter().any(|(root, m)| *m >= may && path.starts_with(root))
}

pub fn check(path: &str, may: May) -> Result<&Path, String> {
    let p = Path::new(path);
    if allowed(&ROOTS.read().unwrap(), p, may) {
        Ok(p)
    } else {
        Err("Resonus has no access to that folder".into())
    }
}

/// What the audio engine may open: a stream, or a file the page may read. mpv
/// knows many more kinds of address, some of which read devices or run filters.
pub fn playable(uri: &str) -> Result<(), String> {
    let refused = || "This kind of address cannot be played".to_string();
    let url = url::Url::parse(uri).map_err(|_| refused())?;
    match url.scheme() {
        "http" | "https" => Ok(()),
        "file" => {
            let path = url.to_file_path().map_err(|_| refused())?;
            check(&path.to_string_lossy(), May::Read).map(|_| ())
        }
        _ => Err(refused()),
    }
}

/// The same for what arrives over the network (a cast): streams only.
pub fn is_stream(uri: &str) -> bool {
    url::Url::parse(uri).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(unix)]
    fn stays_inside_its_folders() {
        let roots = vec![(PathBuf::from("/home/a/data"), May::Own), (PathBuf::from("/home/a/Music"), May::Read), (PathBuf::from("/mnt/m"), May::Write)];
        let ok = |p: &str, m| allowed(&roots, Path::new(p), m);
        assert!(ok("/home/a/data/x/y", May::Own));
        assert!(ok("/home/a/Music/b.flac", May::Read));
        assert!(!ok("/home/a/Music/b.flac", May::Write));
        assert!(ok("/mnt/m/list.m3u8", May::Write));
        assert!(!ok("/mnt/m", May::Own));
        assert!(!ok("/home/a/.ssh/id_ed25519", May::Read));
        assert!(!ok("/home/a/data/../.ssh/id_ed25519", May::Read));
        assert!(!ok("/home/a/data-other/x", May::Read));
        assert!(!ok("data/x", May::Read));
    }

    #[test]
    fn casts_are_streams_only() {
        assert!(is_stream("http://192.168.1.4:4533/rest/stream.view?id=1"));
        for bad in ["file:///etc/passwd", "/etc/passwd", "av://lavfi:sine", "smb://host/x", "edl://x", "memory://x", "fd://0", "http://"] {
            assert!(!is_stream(bad), "{bad}");
        }
    }
}
