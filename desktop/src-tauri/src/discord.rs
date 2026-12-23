//! What is playing, on the user's Discord profile: the desktop's side of the
//! app's `DiscordPresence` module (src/lib/discordPresence.ts).
//!
//! Discord on Linux listens on a socket in the user's runtime folder. No
//! account or token goes through here, only the application's public id. One
//! thread holds the connection: it opens it for the first song, tries again now
//! and then while Discord is not running, and lets go a minute after clearing.

use std::{
    io::{Read, Write},
    path::PathBuf,
    sync::mpsc::{Receiver, RecvTimeoutError, Sender, channel},
    time::{Duration, Instant},
};

use serde::Deserialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter};

#[cfg(unix)]
type Stream = std::os::unix::net::UnixStream;
/// A named pipe, opened like a file.
#[cfg(windows)]
type Stream = std::fs::File;

#[cfg(unix)]
fn connect(path: &std::path::Path) -> std::io::Result<Stream> {
    let stream = Stream::connect(path)?;
    let _ = stream.set_read_timeout(Some(ANSWER_WITHIN));
    let _ = stream.set_write_timeout(Some(ANSWER_WITHIN));
    Ok(stream)
}

// shortcut: no time limit on an answer here; Discord's own thread is all that
// would wait. Use overlapped reads if one is ever seen to hang.
#[cfg(windows)]
fn connect(path: &std::path::Path) -> std::io::Result<Stream> {
    std::fs::OpenOptions::new().read(true).write(true).open(path)
}

#[cfg(windows)]
fn sockets() -> Vec<PathBuf> {
    (0..10).map(|i| PathBuf::from(format!(r"\\.\pipe\discord-ipc-{i}"))).collect()
}

/// Has Discord closed its end? A closed pipe on Windows shows at the next write.
fn closed(stream: &Stream) -> bool {
    #[cfg(unix)]
    {
        let mut b = [0u8; 1];
        let _ = stream.set_nonblocking(true);
        let n = std::os::fd::AsRawFd::as_raw_fd(stream);
        // SAFETY: peeks at one byte of a socket this thread owns.
        let r = unsafe { libc::recv(n, b.as_mut_ptr().cast(), 1, libc::MSG_PEEK | libc::MSG_DONTWAIT) };
        let _ = stream.set_nonblocking(false);
        r == 0
    }
    #[cfg(windows)]
    {
        let _ = stream;
        false
    }
}

const RETRY: Duration = Duration::from_secs(20);
const RELEASE_AFTER: Duration = Duration::from_secs(60);
#[cfg(unix)]
const ANSWER_WITHIN: Duration = Duration::from_secs(10);
const MAX_IMAGE_URL: usize = 300;
/// Discord's `type` for "Listening to".
const LISTENING: u8 = 2;

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

#[derive(Deserialize)]
pub struct Activity {
    name: Option<String>,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    image: Option<String>,
    display: Option<String>,
    start: Option<i64>,
    end: Option<i64>,
}

enum Msg {
    Set(String, Value),
    Clear,
}

pub struct Discord(Sender<Msg>);

impl Discord {
    pub fn start(app: AppHandle) -> Self {
        let (tx, rx) = channel();
        std::thread::Builder::new()
            .name("discord".into())
            .spawn(move || run(app, rx))
            .expect("spawn a thread");
        Self(tx)
    }
}

/// Discord takes 2 to 128 characters.
fn field(v: &Option<String>) -> Option<String> {
    let s = v.as_deref()?.trim();
    (!s.is_empty()).then(|| format!("{s:<2}").chars().take(128).collect())
}

fn activity_json(a: &Activity) -> Value {
    let mut out = json!({
        "name": field(&a.name).unwrap_or_else(|| "Resonus".into()),
        "type": LISTENING,
        // Which line the member list shows: the name, the artist or the title.
        "status_display_type": match a.display.as_deref() { Some("app") => 0, Some("artist") => 1, _ => 2 },
    });
    if let Some(v) = field(&a.title) {
        out["details"] = v.into();
    }
    if let Some(v) = field(&a.artist) {
        out["state"] = v.into();
    }
    if let (Some(start), Some(end)) = (a.start, a.end) {
        out["timestamps"] = json!({ "start": start, "end": end });
    }
    let image = a.image.as_deref().filter(|i| !i.is_empty() && i.len() <= MAX_IMAGE_URL);
    if let Some(v) = image {
        out["assets"]["large_image"] = v.into();
    }
    if let Some(v) = field(&a.album) {
        out["assets"]["large_text"] = v.into();
    }
    out
}

fn frame(activity: Value) -> Value {
    json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": activity },
        "nonce": uuid::Uuid::new_v4().to_string(),
    })
}

/// Where Discord may be listening: its own socket, and the ones its Flatpak and
/// Snap packages keep in a folder of theirs.
#[cfg(unix)]
fn sockets() -> Vec<PathBuf> {
    let base = ["XDG_RUNTIME_DIR", "TMPDIR"]
        .iter()
        .find_map(std::env::var_os)
        .map(PathBuf::from)
        .unwrap_or_else(|| "/tmp".into());
    let dirs = [
        "",
        "app/com.discordapp.Discord",
        "app/com.discordapp.DiscordCanary",
        "app/dev.vencord.Vesktop",
        ".flatpak/com.discordapp.Discord/xdg-run",
        ".flatpak/dev.vencord.Vesktop/xdg-run",
        "snap.discord",
    ];
    dirs.iter().flat_map(|d| (0..10).map(|i| base.join(d).join(format!("discord-ipc-{i}"))).collect::<Vec<_>>()).collect()
}

struct Connection {
    stream: Stream,
    app_id: String,
}

impl Connection {
    /// Err(false) when Discord is not running, Err(true) when it did not answer.
    fn open(app_id: &str) -> Result<Self, bool> {
        let mut found = false;
        for path in sockets() {
            let Ok(stream) = connect(&path) else { continue };
            found = true;
            let mut c = Self { stream, app_id: app_id.into() };
            let hello = json!({ "v": 1, "client_id": app_id });
            if c.write(OP_HANDSHAKE, &hello).is_ok()
                && let Ok((OP_FRAME, v)) = c.read()
                && v["evt"] == "READY"
            {
                return Ok(c);
            }
        }
        Err(found)
    }

    fn write(&mut self, op: u32, v: &Value) -> std::io::Result<()> {
        let body = v.to_string();
        let mut out = Vec::with_capacity(body.len() + 8);
        out.extend(op.to_le_bytes());
        out.extend((body.len() as u32).to_le_bytes());
        out.extend(body.as_bytes());
        self.stream.write_all(&out)
    }

    fn read(&mut self) -> std::io::Result<(u32, Value)> {
        let mut head = [0u8; 8];
        self.stream.read_exact(&mut head)?;
        let word = |i: usize| u32::from_le_bytes([head[i], head[i + 1], head[i + 2], head[i + 3]]);
        let len = word(4) as usize;
        if len > 1 << 20 {
            return Err(std::io::ErrorKind::InvalidData.into());
        }
        let mut body = vec![0u8; len];
        self.stream.read_exact(&mut body)?;
        Ok((word(0), serde_json::from_slice(&body).unwrap_or(Value::Null)))
    }

    /// Sends one and waits for the answer to it.
    fn send(&mut self, v: &Value) -> std::io::Result<()> {
        self.write(OP_FRAME, v)?;
        loop {
            match self.read()? {
                (OP_PING, p) => self.write(OP_PONG, &p)?,
                (OP_CLOSE, _) => return Err(std::io::ErrorKind::ConnectionAborted.into()),
                (_, answer) if answer["nonce"] == v["nonce"] => return Ok(()),
                _ => {}
            }
        }
    }
}

fn run(app: AppHandle, rx: Receiver<Msg>) {
    let mut conn: Option<Connection> = None;
    // The last song asked for, kept so it goes up once Discord is started.
    let mut wanted: Option<(String, Value)> = None;
    let mut release_at: Option<Instant> = None;
    let mut status = "";
    let mut tell = |s: &'static str| {
        if status != s {
            status = s;
            let _ = app.emit("discord-status", json!({ "status": s }));
        }
    };
    loop {
        let wait = match (&wanted, release_at) {
            (Some(_), _) => RETRY,
            (None, Some(at)) => at.saturating_duration_since(Instant::now()),
            // Nothing to do: sleep until there is.
            (None, None) => Duration::from_secs(86_400),
        };
        let mut changed = true;
        match rx.recv_timeout(wait) {
            Ok(mut msg) => {
                // Only the latest is worth sending.
                while let Ok(newer) = rx.try_recv() {
                    msg = newer;
                }
                match msg {
                    Msg::Set(id, a) => {
                        wanted = Some((id, a));
                        release_at = None;
                    }
                    Msg::Clear => {
                        wanted = None;
                        if let Some(c) = conn.as_mut() {
                            if c.send(&frame(Value::Null)).is_err() {
                                conn = None;
                            }
                            release_at = Some(Instant::now() + RELEASE_AFTER);
                        }
                        if conn.is_none() {
                            tell("idle");
                        }
                        continue;
                    }
                }
            }
            Err(RecvTimeoutError::Timeout) => {
                if wanted.is_none() {
                    conn = None;
                    release_at = None;
                    tell("idle");
                    continue;
                }
                changed = false;
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
        let Some((id, activity)) = wanted.as_ref() else { continue };
        if conn.as_ref().is_some_and(|c| c.app_id != *id) {
            conn = None;
        }
        // Up already, and nothing new to say: still there?
        if conn.is_some() && !changed {
            let gone = conn.as_ref().is_some_and(|c| closed(&c.stream));
            if !gone {
                continue;
            }
            conn = None;
        }
        for _ in 0..2 {
            if conn.is_none() {
                match Connection::open(id) {
                    Ok(c) => conn = Some(c),
                    Err(found) => {
                        tell(if found { "noAnswer" } else { "noDiscord" });
                        break;
                    }
                }
            }
            // A connection from before Discord was restarted fails here, once.
            match conn.as_mut().map(|c| c.send(&frame(activity.clone()))) {
                Some(Ok(())) => {
                    tell("connected");
                    break;
                }
                _ => conn = None,
            }
        }
    }
}

#[tauri::command]
pub fn discord_set(d: tauri::State<'_, Discord>, app_id: String, activity: Activity) {
    let _ = d.0.send(Msg::Set(app_id, activity_json(&activity)));
}

#[tauri::command]
pub fn discord_clear(d: tauri::State<'_, Discord>) {
    let _ = d.0.send(Msg::Clear);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_keeps_to_discords_limits() {
        let a = Activity {
            name: None,
            title: Some("X".into()),
            artist: Some("é".repeat(200)),
            album: Some("  ".into()),
            image: Some(format!("https://e.org/{}", "a".repeat(400))),
            display: Some("artist".into()),
            start: Some(1),
            end: Some(2),
        };
        let v = activity_json(&a);
        assert_eq!(v["name"], "Resonus");
        assert_eq!(v["details"], "X ");
        assert_eq!(v["state"].as_str().unwrap().chars().count(), 128);
        assert_eq!(v["status_display_type"], 1);
        assert!(v.get("assets").is_none());
        assert_eq!(v["timestamps"]["end"], 2);
    }
}
