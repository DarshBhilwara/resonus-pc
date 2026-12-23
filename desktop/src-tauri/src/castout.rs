//! Casting out: playing on a UPnP/DLNA speaker or TV on the network. The
//! desktop's side of the app's `UpnpCast` module (src/store/upnp.ts).
//!
//! The speaker is handed one song's address at a time and fetches it from the
//! server itself. It is asked once a second where it is; when it stops at the
//! end of a song, the next one in the queue is sent.
//!
//! shortcut: Sonos is treated as any other speaker (no grouping), there is a
//! short gap between songs, and files that only exist on this computer cannot
//! be cast. Add SetNextAVTransportURI, Sonos groups or a file server when
//! someone misses them.

use std::{
    collections::HashMap,
    net::{Ipv4Addr, SocketAddr},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::json;
use socket2::{Domain, Protocol, Socket, Type};
use tauri::{AppHandle, Emitter, Manager};
use tokio::{net::UdpSocket, sync::Mutex};

use crate::{desktop::Desktop, renderer};

const AVT: &str = "urn:schemas-upnp-org:service:AVTransport:1";
const RCS: &str = "urn:schemas-upnp-org:service:RenderingControl:1";
/// Speakers answer a search to the port it came from; fixed, so that a
/// firewall can be told to let them in.
const SEARCH_PORT: u16 = 49495;
const LOST_AFTER: Duration = Duration::from_secs(30);

#[derive(Clone)]
struct Device {
    name: String,
    avt: String,
    rcs: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    id: String,
    name: String,
    address: String,
    #[serde(rename = "isTV")]
    is_tv: bool,
    is_sonos: bool,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Track {
    id: String,
    url: String,
    mime: String,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    artwork_url: Option<String>,
    #[serde(default)]
    duration_sec: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Queue {
    tracks: Vec<Track>,
    current_index: usize,
    #[serde(default)]
    play_mode: String,
    #[serde(default)]
    autoplay: bool,
}

struct Session {
    device: Device,
    queue: Vec<Track>,
    index: usize,
    mode: String,
    /// What we last asked for.
    want_play: bool,
    /// It has played since the last load, so a stop can be the end of the song.
    played: bool,
    position: f64,
    duration: f64,
    /// It reports our own address back, so another one means another app.
    echoes: bool,
    others: u32,
    failing_since: Option<Instant>,
    volume: i64,
    polls: u32,
    /// The end of the queue, or a stop that was not ours.
    ended: bool,
}

#[derive(Default)]
pub struct CastOut {
    devices: std::sync::Mutex<HashMap<String, Device>>,
    session: Mutex<Option<Session>>,
    poll: std::sync::Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

// ── Finding speakers ────────────────────────────────────────────────────────

async fn discover(ms: u64) -> Vec<String> {
    let search = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: urn:schemas-upnp-org:device:MediaRenderer:1\r\n\r\n";
    let dest: SocketAddr = (Ipv4Addr::new(239, 255, 255, 250), 1900).into();
    let tasks = renderer::interfaces().into_iter().map(|ip| async move {
        let mut found = Vec::new();
        let Ok(s) = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)) else { return found };
        let _ = s.set_multicast_if_v4(&ip);
        let bound = s
            .bind(&SocketAddr::from((ip, SEARCH_PORT)).into())
            .or_else(|_| s.bind(&SocketAddr::from((ip, 0)).into()));
        if bound.is_err() || s.set_nonblocking(true).is_err() {
            return found;
        }
        let Ok(sock) = UdpSocket::from_std(s.into()) else { return found };
        for _ in 0..2 {
            let _ = sock.send_to(search.as_bytes(), dest).await;
        }
        let mut buf = [0u8; 2048];
        let until = tokio::time::Instant::now() + Duration::from_millis(ms);
        while let Ok(Ok((n, _))) = tokio::time::timeout_at(until, sock.recv_from(&mut buf)).await {
            let text = String::from_utf8_lossy(&buf[..n]);
            let location = text.lines().find_map(|l| {
                let (k, v) = l.split_once(':')?;
                k.eq_ignore_ascii_case("location").then(|| v.trim().to_string())
            });
            if let Some(l) = location
                && !found.contains(&l)
            {
                found.push(l);
            }
        }
        found
    });
    let mut all: Vec<String> = futures_util::future::join_all(tasks).await.concat();
    all.sort();
    all.dedup();
    all
}

/// The text of the first `<name>…</name>`.
fn tag(xml: &str, name: &str) -> Option<String> {
    let start = xml.find(&format!("<{name}>"))? + name.len() + 2;
    let end = xml[start..].find(&format!("</{name}>"))? + start;
    Some(renderer::unesc(xml[start..end].trim()))
}

fn parse_description(xml: &str, location: &str) -> Option<(Found, Device)> {
    let base = url::Url::parse(&tag(xml, "URLBase").unwrap_or_else(|| location.to_string())).ok()?;
    let control = |service: &str| {
        xml.split("<service>")
            .skip(1)
            .find(|block| block.contains(service))
            .and_then(|block| tag(block, "controlURL"))
            .and_then(|path| base.join(&path).ok())
            .map(String::from)
    };
    let name = tag(xml, "friendlyName")?;
    let model = tag(xml, "modelName").unwrap_or_default();
    let found = Found {
        id: tag(xml, "UDN")?,
        name: name.clone(),
        address: base.host_str()?.to_string(),
        is_tv: format!("{name} {model}").to_lowercase().contains("tv"),
        is_sonos: false,
    };
    Some((found, Device { name, avt: control("service:AVTransport:")?, rcs: control("service:RenderingControl:") }))
}

fn http() -> reqwest::Client {
    reqwest::Client::builder().timeout(Duration::from_secs(5)).no_proxy().build().unwrap_or_default()
}

#[tauri::command]
pub async fn cast_search(app: AppHandle, ms: u64) -> Result<Vec<Found>, String> {
    let settings = app.state::<Desktop>().settings();
    if !settings.cast_to_speakers {
        return Ok(Vec::new());
    }
    let own = format!("uuid:{}", settings.renderer_uuid);
    let client = http();
    let fetches = discover(ms.clamp(1000, 8000)).await.into_iter().map(|location| {
        let client = client.clone();
        async move {
            let xml = client.get(&location).send().await.ok()?.text().await.ok()?;
            parse_description(&xml, &location)
        }
    });
    let mut list = Vec::new();
    let state = app.state::<CastOut>();
    for (found, device) in futures_util::future::join_all(fetches).await.into_iter().flatten() {
        if found.id != own {
            state.devices.lock().unwrap().insert(found.id.clone(), device);
            list.push(found);
        }
    }
    Ok(list)
}

// ── Talking to one ──────────────────────────────────────────────────────────

async fn soap(url: &str, service: &str, action: &str, args: &str) -> Result<String, String> {
    let body = format!(
        r#"<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:{action} xmlns:u="{service}"><InstanceID>0</InstanceID>{args}</u:{action}></s:Body></s:Envelope>"#
    );
    let res = http()
        .post(url)
        .header("Content-Type", "text/xml; charset=\"utf-8\"")
        .header("SOAPACTION", format!("\"{service}#{action}\""))
        .body(body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    if status.is_success() {
        Ok(text)
    } else {
        Err(format!("{action}: {status} {}", tag(&text, "errorDescription").unwrap_or_default()))
    }
}

/// The description of a song, which speakers ask for alongside its address.
fn didl(t: &Track) -> String {
    let esc = renderer::esc;
    let artist = t.artist.as_deref().unwrap_or_default();
    format!(
        r#"<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="0" parentID="-1" restricted="1"><dc:title>{}</dc:title><dc:creator>{a}</dc:creator><upnp:artist>{a}</upnp:artist><upnp:album>{}</upnp:album><upnp:albumArtURI>{}</upnp:albumArtURI><upnp:class>object.item.audioItem.musicTrack</upnp:class><res protocolInfo="http-get:*:{}:*" duration="{}">{}</res></item></DIDL-Lite>"#,
        esc(&t.title),
        esc(t.album.as_deref().unwrap_or_default()),
        esc(t.artwork_url.as_deref().unwrap_or_default()),
        esc(&t.mime),
        renderer::hms(t.duration_sec),
        esc(&t.url),
        a = esc(artist),
    )
}

impl Session {
    async fn avt(&self, action: &str, args: &str) -> Result<String, String> {
        soap(&self.device.avt, AVT, action, args).await
    }

    async fn play(&mut self) -> bool {
        self.want_play = true;
        self.ended = false;
        self.avt("Play", "<Speed>1</Speed>").await.is_ok()
    }

    /// Hands over the song at `index`.
    async fn load(&mut self, app: &AppHandle, autoplay: bool) -> bool {
        let Some(track) = self.queue.get(self.index).cloned() else { return false };
        let args = format!(
            "<CurrentURI>{}</CurrentURI><CurrentURIMetaData>{}</CurrentURIMetaData>",
            renderer::esc(&track.url),
            renderer::esc(&didl(&track))
        );
        self.played = false;
        self.echoes = false;
        self.others = 0;
        self.ended = false;
        self.position = 0.0;
        self.duration = track.duration_sec;
        let mut set = self.avt("SetAVTransportURI", &args).await;
        if set.is_err() {
            // Some only take a new address when stopped.
            let _ = self.avt("Stop", "").await;
            set = self.avt("SetAVTransportURI", &args).await;
        }
        if let Err(e) = set {
            let _ = app.emit("castout-note", json!({ "text": e }));
            return false;
        }
        self.want_play = autoplay;
        !autoplay || self.play().await
    }

    fn next_index(&self) -> Option<usize> {
        let len = self.queue.len();
        match self.mode.to_uppercase().as_str() {
            "REPEAT_ONE" => Some(self.index),
            "REPEAT_ALL" | "SHUFFLE" if len > 0 => Some((self.index + 1) % len),
            _ => (self.index + 1 < len).then_some(self.index + 1),
        }
    }

    /// Looks at where the speaker is. Returns why the session is over, if it is.
    async fn poll(&mut self, app: &AppHandle) -> Option<&'static str> {
        let info = self.avt("GetTransportInfo", "").await;
        let position = self.avt("GetPositionInfo", "").await;
        let (Ok(info), Ok(position)) = (info, position) else {
            let since = *self.failing_since.get_or_insert_with(Instant::now);
            if since.elapsed() >= LOST_AFTER {
                return Some("unreachable");
            }
            if self.want_play {
                let _ = app.emit("castout-state", json!({ "playbackState": "BUFFERING", "reachable": false }));
            }
            return None;
        };
        self.failing_since = None;
        let state = tag(&info, "CurrentTransportState").unwrap_or_default();
        let uri = tag(&position, "TrackURI").unwrap_or_default();
        let ours = self.queue.get(self.index).map(|t| t.url.as_str()).unwrap_or_default();
        if uri == ours {
            self.echoes = true;
            self.others = 0;
        } else if self.echoes && !uri.is_empty() && state == "PLAYING" {
            self.others += 1;
            if self.others >= 3 {
                return Some("replaced");
            }
        }
        let secs = |name| tag(&position, name).and_then(|v| renderer::parse_hms(&v)).unwrap_or(0.0);
        let shown = match state.as_str() {
            "PLAYING" => {
                self.played = true;
                self.ended = false;
                self.position = secs("RelTime");
                let d = secs("TrackDuration");
                if d > 0.0 {
                    self.duration = d;
                }
                "PLAYING"
            }
            "PAUSED_PLAYBACK" => {
                self.position = secs("RelTime");
                "PAUSED"
            }
            "TRANSITIONING" => "BUFFERING",
            // Stopped while we want it playing, after it did: the end of the song
            // or somebody's stop button.
            _ if self.want_play && self.played => {
                let near_end = self.duration <= 0.0 || self.position >= self.duration - (self.duration * 0.1).max(5.0);
                match self.next_index().filter(|_| near_end) {
                    Some(next) => {
                        self.index = next;
                        self.load(app, true).await;
                        "BUFFERING"
                    }
                    None => {
                        self.want_play = false;
                        self.ended = true;
                        "STOPPED"
                    }
                }
            }
            // Not started yet.
            _ if self.want_play => "BUFFERING",
            _ if self.ended => "STOPPED",
            _ => "PAUSED",
        };
        if self.polls % 3 == 0
            && let Some(rcs) = &self.device.rcs
            && let Ok(v) = soap(rcs, RCS, "GetVolume", "<Channel>Master</Channel>").await
        {
            self.volume = tag(&v, "CurrentVolume").and_then(|v| v.parse().ok()).unwrap_or(-1);
        }
        self.polls += 1;
        let _ = app.emit(
            "castout-state",
            json!({
                "playbackState": shown,
                "positionMs": self.position * 1000.0,
                "durationMs": self.duration * 1000.0,
                "nativeQueueManaged": true,
                "queueIndex": self.index,
                "trackId": self.queue.get(self.index).map(|t| t.id.as_str()).unwrap_or_default(),
                "volume": self.volume,
                "reachable": true,
            }),
        );
        None
    }
}

// ── Commands ────────────────────────────────────────────────────────────────

fn stop_polling(state: &CastOut) {
    if let Some(task) = state.poll.lock().unwrap().take() {
        task.abort();
    }
}

#[tauri::command]
pub async fn cast_connect(app: AppHandle, id: String) -> Result<bool, String> {
    let state = app.state::<CastOut>();
    let Some(device) = state.devices.lock().unwrap().get(&id).cloned() else { return Ok(false) };
    if soap(&device.avt, AVT, "GetTransportInfo", "").await.is_err() {
        return Ok(false);
    }
    log::info!("cast: connected to {}", device.name);
    stop_polling(&state);
    *state.session.lock().await = Some(Session {
        device,
        queue: Vec::new(),
        index: 0,
        mode: String::new(),
        want_play: false,
        played: false,
        position: 0.0,
        duration: 0.0,
        echoes: false,
        others: 0,
        failing_since: None,
        volume: -1,
        polls: 0,
        ended: false,
    });
    let handle = app.clone();
    *state.poll.lock().unwrap() = Some(tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let state = handle.state::<CastOut>();
            let mut guard = state.session.lock().await;
            let Some(session) = guard.as_mut() else { break };
            if session.queue.is_empty() {
                continue;
            }
            if let Some(reason) = session.poll(&handle).await {
                *guard = None;
                let _ = handle.emit("castout-lost", json!({ "reason": reason }));
                break;
            }
        }
    }));
    Ok(true)
}

#[tauri::command]
pub async fn cast_disconnect(app: AppHandle) -> Result<(), String> {
    let state = app.state::<CastOut>();
    stop_polling(&state);
    if let Some(session) = state.session.lock().await.take() {
        let _ = session.avt("Stop", "").await;
    }
    Ok(())
}

#[tauri::command]
pub async fn cast_load_queue(app: AppHandle, payload: String) -> Result<bool, String> {
    let q: Queue = serde_json::from_str(&payload).map_err(|e| e.to_string())?;
    let state = app.state::<CastOut>();
    let mut guard = state.session.lock().await;
    let Some(s) = guard.as_mut() else { return Ok(false) };
    s.queue = q.tracks;
    s.index = q.current_index;
    s.mode = q.play_mode;
    Ok(s.load(&app, q.autoplay).await)
}

/// The queue changed (reordered, added to) while the song carries on.
#[tauri::command]
pub async fn cast_sync_queue(app: AppHandle, payload: String) -> Result<bool, String> {
    let q: Queue = serde_json::from_str(&payload).map_err(|e| e.to_string())?;
    let state = app.state::<CastOut>();
    let mut guard = state.session.lock().await;
    let Some(s) = guard.as_mut() else { return Ok(false) };
    s.queue = q.tracks;
    s.index = q.current_index;
    s.mode = q.play_mode;
    Ok(true)
}

/// Play, pause, seek and volume. `value` is seconds or 0 to 100.
#[tauri::command]
pub async fn cast_cmd(app: AppHandle, cmd: String, value: Option<f64>) -> Result<bool, String> {
    let state = app.state::<CastOut>();
    let mut guard = state.session.lock().await;
    let Some(s) = guard.as_mut() else { return Ok(false) };
    let value = value.unwrap_or(0.0);
    Ok(match cmd.as_str() {
        // A speaker that stopped by itself has to be handed the song again.
        "play" if s.ended => s.load(&app, true).await,
        "play" => s.play().await,
        "pause" => {
            s.want_play = false;
            s.avt("Pause", "").await.is_ok()
        }
        "seek" => s
            .avt("Seek", &format!("<Unit>REL_TIME</Unit><Target>{}</Target>", renderer::hms(value)))
            .await
            .is_ok(),
        "volume" => match &s.device.rcs {
            Some(rcs) => {
                s.volume = value as i64;
                let args = format!("<Channel>Master</Channel><DesiredVolume>{}</DesiredVolume>", s.volume);
                soap(rcs, RCS, "SetVolume", &args).await.is_ok()
            }
            None => false,
        },
        _ => false,
    })
}

#[tauri::command]
pub async fn cast_get_volume(app: AppHandle) -> Result<i64, String> {
    let state = app.state::<CastOut>();
    let guard = state.session.lock().await;
    let Some(rcs) = guard.as_ref().and_then(|s| s.device.rcs.clone()) else { return Ok(-1) };
    let answer = soap(&rcs, RCS, "GetVolume", "<Channel>Master</Channel>").await;
    Ok(answer.ok().and_then(|v| tag(&v, "CurrentVolume")?.parse().ok()).unwrap_or(-1))
}

#[tauri::command]
pub async fn cast_set_play_mode(app: AppHandle, mode: String) -> Result<bool, String> {
    let state = app.state::<CastOut>();
    let mut guard = state.session.lock().await;
    let Some(s) = guard.as_mut() else { return Ok(false) };
    s.mode = mode;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_description() {
        let xml = "<root><device><friendlyName>Kitchen &amp; hall</friendlyName><UDN>uuid:1</UDN><serviceList>\
            <service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>/rc</controlURL></service>\
            <service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>avt</controlURL></service>\
            </serviceList></device></root>";
        let (found, device) = parse_description(xml, "http://10.0.0.5:8000/d/desc.xml").unwrap();
        assert_eq!((found.name.as_str(), found.address.as_str()), ("Kitchen & hall", "10.0.0.5"));
        assert_eq!(device.avt, "http://10.0.0.5:8000/d/avt");
        assert_eq!(device.rcs.as_deref(), Some("http://10.0.0.5:8000/rc"));
    }
}
