//! Filesystem bridge for the web UI.
//!
//! Resonus reaches files through expo-file-system, whose newer API is mostly
//! synchronous (`file.exists`, `dir.create()`, `file.write()`). Tauri's IPC is
//! async-only, so the small, fast operations go through a custom `rfs://`
//! protocol that the JS shim calls with synchronous XHR. Transfers that take
//! long (downloads) are commands with progress events instead.
//!
//! Every path is checked against the folders the app was given (access.rs), and
//! only the app's own page is answered.

use std::{
    collections::HashMap,
    fs,
    io::Write,
    path::Path,
    sync::Mutex,
    time::{Duration, Instant, UNIX_EPOCH},
};

use futures_util::StreamExt;
use serde::Serialize;
use serde_json::json;
use tauri::{
    AppHandle, Emitter, State,
    http::{Request, Response},
};
use tokio::{io::AsyncWriteExt, task::AbortHandle};

use crate::access::{self, May};

type OpResult = Result<(&'static str, Vec<u8>), (u16, String)>;

fn err<E: std::fmt::Display>(e: E) -> (u16, String) {
    (500, e.to_string())
}

/// Where the app's own page lives.
const PAGE: &str = if cfg!(debug_assertions) {
    "http://localhost:8097"
} else if cfg!(windows) {
    "http://tauri.localhost"
} else {
    "tauri://localhost"
};

fn respond(status: u16, content_type: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header("Content-Type", content_type)
        .header("Access-Control-Allow-Origin", PAGE)
        .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        .header("Access-Control-Allow-Headers", "*")
        .body(body)
        .expect("static response parts are valid")
}

/// Entry point for `rfs://localhost/<op>?p=<path>&...`.
pub fn handle_protocol(req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    if req.method() == "OPTIONS" {
        return respond(204, "text/plain", Vec::new());
    }
    let op = req.uri().path().trim_start_matches('/').to_string();
    let q: HashMap<String, String> = req
        .uri()
        .query()
        .map(|q| url::form_urlencoded::parse(q.as_bytes()).into_owned().collect())
        .unwrap_or_default();
    match run(&op, &q, req.body()) {
        Ok((ctype, body)) => respond(200, ctype, body),
        Err((status, msg)) => respond(status, "text/plain; charset=utf-8", msg.into_bytes()),
    }
}

fn arg<'a>(q: &'a HashMap<String, String>, key: &str) -> Result<&'a str, (u16, String)> {
    q.get(key)
        .map(String::as_str)
        .ok_or((400, format!("missing '{key}'")))
}

/// The path in `key`, if the page may do that with it.
fn path_for<'a>(q: &'a HashMap<String, String>, key: &str, may: May) -> Result<&'a str, (u16, String)> {
    let p = arg(q, key)?;
    access::check(p, may).map_err(|e| (403, e))?;
    Ok(p)
}

fn flag(q: &HashMap<String, String>, key: &str) -> bool {
    q.get(key).is_some_and(|v| v == "1")
}

fn json_ok(v: serde_json::Value) -> OpResult {
    Ok(("application/json", v.to_string().into_bytes()))
}

fn run(op: &str, q: &HashMap<String, String>, body: &[u8]) -> OpResult {
    match op {
        "stat" => {
            let path = path_for(q, "p", May::Read)?;
            match fs::metadata(path) {
                Ok(md) => json_ok(json!({
                    "exists": true,
                    "isDir": md.is_dir(),
                    "size": md.len(),
                    "mtime": md.modified().ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map_or(0.0, |d| d.as_secs_f64()),
                })),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => json_ok(json!({
                    "exists": false, "isDir": false, "size": 0, "mtime": 0.0
                })),
                Err(e) => Err(err(e)),
            }
        }
        "list" => {
            let mut names = Vec::new();
            for entry in fs::read_dir(path_for(q, "p", May::Read)?).map_err(err)? {
                names.push(entry.map_err(err)?.file_name().to_string_lossy().into_owned());
            }
            names.sort();
            json_ok(json!(names))
        }
        "mkdir" => {
            let path = path_for(q, "p", May::Write)?;
            if flag(q, "intermediates") {
                fs::create_dir_all(path).map_err(err)?;
            } else {
                match fs::create_dir(path) {
                    Ok(()) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && flag(q, "idempotent") => {}
                    Err(e) => return Err(err(e)),
                }
            }
            json_ok(json!(true))
        }
        "rm" => {
            // Whole folders only where the app made them.
            let is_dir = fs::symlink_metadata(arg(q, "p")?).is_ok_and(|m| m.is_dir());
            remove_all(Path::new(path_for(q, "p", if is_dir { May::Own } else { May::Write })?)).map_err(err)?;
            json_ok(json!(true))
        }
        "mv" => {
            let is_dir = fs::symlink_metadata(arg(q, "p")?).is_ok_and(|m| m.is_dir());
            let from = path_for(q, "p", if is_dir { May::Own } else { May::Write })?;
            let to = path_for(q, "to", May::Write)?;
            if fs::rename(from, to).is_err() {
                // Across file systems rename fails; copy then remove.
                copy_recursive(Path::new(from), Path::new(to)).map_err(err)?;
                remove_all(Path::new(from)).map_err(err)?;
            }
            json_ok(json!(true))
        }
        "cp" => {
            copy_recursive(Path::new(path_for(q, "p", May::Read)?), Path::new(path_for(q, "to", May::Write)?)).map_err(err)?;
            json_ok(json!(true))
        }
        "read" => {
            let io = |e: std::io::Error| {
                let status = if e.kind() == std::io::ErrorKind::NotFound { 404 } else { 500 };
                (status, e.to_string())
            };
            let path = path_for(q, "p", May::Read)?;
            // `pos` and `len` read a piece: the scanner asks for the first few
            // bytes of every song for its tags, never the whole file.
            let bytes = match q.get("len") {
                Some(len) => {
                    use std::io::{Read, Seek, SeekFrom};
                    let pos: u64 = q.get("pos").and_then(|v| v.parse().ok()).unwrap_or(0);
                    let len: u64 = len.parse().map_err(|_| (400, "bad 'len'".to_string()))?;
                    let mut f = fs::File::open(path).map_err(io)?;
                    f.seek(SeekFrom::Start(pos)).map_err(io)?;
                    let mut buf = Vec::new();
                    f.take(len).read_to_end(&mut buf).map_err(io)?;
                    buf
                }
                None => fs::read(path).map_err(io)?,
            };
            Ok(("application/octet-stream", bytes))
        }
        "write" => {
            let path = path_for(q, "p", May::Write)?;
            if flag(q, "append") {
                fs::OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(path)
                    .and_then(|mut f| f.write_all(body))
                    .map_err(err)?;
            } else {
                fs::write(path, body).map_err(err)?;
            }
            json_ok(json!(true))
        }
        "dirsize" => json_ok(json!(dir_size(Path::new(path_for(q, "p", May::Read)?)))),
        "disk" => {
            let (free, total) = disk_space(path_for(q, "p", May::Read)?).map_err(err)?;
            json_ok(json!({ "free": free, "total": total }))
        }
        other => Err((404, format!("unknown op '{other}'"))),
    }
}

fn remove_all(path: &Path) -> std::io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(md) if md.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        // Deleting what is not there is not an error, as in expo-file-system.
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

fn copy_recursive(from: &Path, to: &Path) -> std::io::Result<()> {
    if fs::metadata(from)?.is_dir() {
        fs::create_dir_all(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(from, to).map(|_| ())
    }
}

fn dir_size(path: &Path) -> u64 {
    let Ok(md) = fs::metadata(path) else { return 0 };
    if !md.is_dir() {
        return md.len();
    }
    fs::read_dir(path)
        .map(|rd| rd.flatten().map(|e| dir_size(&e.path())).sum())
        .unwrap_or(0)
}

/// (free, total) bytes of the file system holding `path`.
#[cfg(windows)]
fn disk_space(path: &str) -> Result<(u64, u64), String> {
    let wide: Vec<u16> = path.encode_utf16().chain([0]).collect();
    let (mut free, mut total) = (0u64, 0u64);
    // SAFETY: a terminated path, and two numbers to write into.
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, std::ptr::null_mut())
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok((free, total))
}

#[cfg(unix)]
fn disk_space(path: &str) -> Result<(u64, u64), String> {
    let c = std::ffi::CString::new(path).map_err(|e| e.to_string())?;
    // SAFETY: statvfs only writes into the zeroed struct we hand it.
    let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(c.as_ptr(), &mut s) } != 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let frsize = s.f_frsize as u64;
    Ok((s.f_bavail as u64 * frsize, s.f_blocks as u64 * frsize))
}

// ── Downloads ───────────────────────────────────────────────────────────────

/// Running downloads, so `fs_download_cancel` can stop one.
#[derive(Default)]
pub struct Downloads(Mutex<HashMap<String, AbortHandle>>);

#[derive(Serialize)]
pub struct DownloadResult {
    status: u16,
    headers: HashMap<String, String>,
}

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    written: u64,
    total: u64,
}

async fn run_download(
    app: AppHandle,
    id: String,
    url: String,
    dest: String,
    headers: HashMap<String, String>,
) -> Result<DownloadResult, String> {
    let mut req = reqwest::Client::new().get(&url);
    for (k, v) in &headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.map_err(|e| e.to_string())?;
    let status = resp.status().as_u16();
    let out_headers = resp
        .headers()
        .iter()
        .filter_map(|(k, v)| Some((k.as_str().to_string(), v.to_str().ok()?.to_string())))
        .collect();
    let total = resp.content_length().unwrap_or(0);

    // Like expo-file-system, the body is written whatever the status is; the
    // caller looks at `status` and deletes what it does not want.
    let mut file = tokio::fs::File::create(&dest).await.map_err(|e| e.to_string())?;
    let mut written = 0u64;
    let mut last = Instant::now();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        written += chunk.len() as u64;
        if last.elapsed() >= Duration::from_millis(100) {
            last = Instant::now();
            let _ = app.emit("fs-download-progress", Progress { id: id.clone(), written, total });
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    let _ = app.emit("fs-download-progress", Progress { id, written, total: total.max(written) });
    Ok(DownloadResult { status, headers: out_headers })
}

#[tauri::command]
pub async fn fs_download(
    app: AppHandle,
    state: State<'_, Downloads>,
    id: String,
    url: String,
    dest: String,
    headers: HashMap<String, String>,
) -> Result<DownloadResult, String> {
    access::check(&dest, May::Write)?;
    let task = tokio::spawn(run_download(app, id.clone(), url, dest.clone(), headers));
    state.0.lock().unwrap().insert(id.clone(), task.abort_handle());
    let result = task.await;
    state.0.lock().unwrap().remove(&id);
    match result {
        Ok(r) => r,
        Err(_) => {
            // Aborted: do not leave half a song behind.
            let _ = fs::remove_file(&dest);
            Err("cancelled".into())
        }
    }
}

#[tauri::command]
pub fn fs_download_cancel(state: State<'_, Downloads>, id: String) {
    if let Some(handle) = state.0.lock().unwrap().remove(&id) {
        handle.abort();
    }
}

/// One name in a path, made of text that another server chose.
fn file_name(text: &str) -> String {
    let clean: String = text.chars().map(|c| if r#"/\:*?"<>|"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    let clean: String = clean.trim_matches([' ', '.']).chars().take(100).collect();
    // Names Windows keeps for itself, with or without an ending.
    let stem = clean.split('.').next().unwrap_or("").trim().to_ascii_uppercase();
    let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    match (clean.is_empty(), device) {
        (true, _) => "Unknown".into(),
        (_, true) => format!("_{clean}"),
        _ => clean,
    }
}

/// Downloads a song into `folder/artist/album/name`. Never replaces a file.
#[tauri::command]
pub async fn copy_song(
    url: String,
    folder: String,
    artist: String,
    album: String,
    name: String,
    headers: HashMap<String, String>,
) -> Result<String, String> {
    access::check(&folder, May::Write)?;
    if !Path::new(&folder).is_dir() {
        return Err("That folder is not there".into());
    }
    let dir = Path::new(&folder).join(file_name(&artist)).join(file_name(&album));
    let dest = dir.join(file_name(&name));
    if dest.exists() {
        return Err("exists".into());
    }
    let mut req = reqwest::Client::new().get(&url);
    for (k, v) in &headers {
        req = req.header(k, v);
    }
    let resp = req.send().await.and_then(|r| r.error_for_status()).map_err(|e| e.without_url().to_string())?;
    // A refusal from a Subsonic server is a 200 with a message in it.
    let kind = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("");
    if ["json", "xml", "text/html"].iter().any(|k| kind.contains(k)) {
        return Err("The server did not send the song".into());
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let part = dir.join(format!("{}.part", file_name(&name)));
    let written: Result<(), String> = async {
        let mut file = tokio::fs::File::create(&part).await.map_err(|e| e.to_string())?;
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| e.without_url().to_string())?;
            file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        }
        file.flush().await.map_err(|e| e.to_string())
    }
    .await;
    match written.and_then(|()| std::fs::rename(&part, &dest).map_err(|e| e.to_string())) {
        Ok(()) => Ok(crate::slashed(&dest)),
        Err(e) => {
            let _ = fs::remove_file(&part);
            Err(e)
        }
    }
}

#[cfg(test)]
mod copy_tests {
    #[test]
    fn a_name_from_elsewhere_stays_inside_the_folder() {
        use super::file_name;
        assert_eq!(file_name("../../etc"), "_.._etc");
        assert_eq!(file_name(".."), "Unknown");
        assert_eq!(file_name("AC/DC: Live?"), "AC_DC_ Live_");
        assert_eq!(file_name("con.flac"), "_con.flac");
        assert_eq!(file_name("Contra"), "Contra");
    }
}

/// Lets the self-test (and the shims, while developing) print to the terminal.
#[tauri::command]
pub fn debug_log(msg: String) {
    println!("[webview] {msg}");
}
