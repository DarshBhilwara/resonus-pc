//! A UPnP/DLNA media renderer: Resonus Desktop as a place to cast to.
//!
//! The phone app lists the renderers it finds on the network in its Output
//! sheet (it searches with SSDP, reads the device description, and drives the
//! AVTransport and RenderingControl services with SOAP). Announcing ourselves
//! as one puts "Resonus Desktop" in that list, with no change to the phone.
//!
//! The phone does the queue: it sends one stream address at a time (and the next
//! one, for a gapless join), asks for the position about once a second, and
//! decides for itself when a track has ended (a STOPPED state near the end). So
//! this only has to behave like an ordinary renderer. What it plays goes through
//! its own mpv player ("renderer"), apart from the app's.

use std::{
    net::{Ipv4Addr, SocketAddr, UdpSocket as StdUdp},
    sync::{Arc, Mutex},
    time::Duration,
};

use serde_json::json;
use socket2::{Domain, Protocol, Socket, Type};
use tauri::{AppHandle, Emitter, Manager};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream, UdpSocket},
};

use crate::audio::{self, Player};

const MCAST: Ipv4Addr = Ipv4Addr::new(239, 255, 255, 250);
const SSDP_PORT: u16 = 1900;
const DEVICE_TYPE: &str = "urn:schemas-upnp-org:device:MediaRenderer:1";
const AVT: &str = "urn:schemas-upnp-org:service:AVTransport:1";
const RCS: &str = "urn:schemas-upnp-org:service:RenderingControl:1";
const CMS: &str = "urn:schemas-upnp-org:service:ConnectionManager:1";
const PLAYER_ID: &str = "renderer";
const PREFERRED_PORT: u16 = 49494;
const SERVER: &str = "Linux/6 UPnP/1.0 ResonusDesktop/0.8";

#[derive(Default)]
struct St {
    uri: String,
    meta: String,
    next_uri: String,
    next_meta: String,
    /// Play has been sent since the address was set.
    played: bool,
    /// The controller wants it playing (so a load is a "transition", not a stop).
    want_play: bool,
    /// Stopped by the controller, as opposed to having reached the end.
    stopped_by_ctl: bool,
    last_pos: f64,
    last_dur: f64,
    volume: f64,
    muted: bool,
}

struct Shared {
    app: AppHandle,
    uuid: String,
    name: String,
    st: Mutex<St>,
}

struct Running {
    shared: Arc<Shared>,
    name: String,
    port: u16,
    tasks: Vec<tauri::async_runtime::JoinHandle<()>>,
}

#[derive(Default)]
pub struct Renderer {
    running: Mutex<Option<Running>>,
    /// The app's volume (0 to 1), kept so a renderer that starts later has it.
    volume: Mutex<Option<f64>>,
}

// ── Start and stop ──────────────────────────────────────────────────────────

/// Brings the renderer in line with the settings: running with that name, or not.
pub fn apply(app: &AppHandle, enabled: bool, name: &str, uuid: &str) {
    let renderer = app.state::<Renderer>();
    let mut running = renderer.running.lock().unwrap();
    if let Some(cur) = running.as_ref() {
        if enabled && cur.name == name {
            return;
        }
    }
    if let Some(cur) = running.take() {
        stop(cur);
    }
    if !enabled {
        return;
    }
    let volume = renderer.volume.lock().unwrap().unwrap_or(0.3);
    match start(app, name, uuid, volume) {
        Ok(r) => *running = Some(r),
        Err(e) => log::warn!("renderer: could not start: {e}"),
    }
}

pub(crate) fn interfaces() -> Vec<Ipv4Addr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .filter_map(|i| match i.ip() {
            std::net::IpAddr::V4(ip) => Some(ip),
            _ => None,
        })
        .collect()
}

fn start(app: &AppHandle, name: &str, uuid: &str, volume: f64) -> Result<Running, String> {
    let listener = std::net::TcpListener::bind(("0.0.0.0", PREFERRED_PORT))
        .or_else(|_| std::net::TcpListener::bind(("0.0.0.0", 0)))
        .map_err(|e| e.to_string())?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();

    let shared = Arc::new(Shared {
        app: app.clone(),
        uuid: uuid.to_string(),
        name: name.to_string(),
        st: Mutex::new(St { volume: (volume * 100.0).round(), ..St::default() }),
    });

    let mut tasks = Vec::new();
    let sh = shared.clone();
    tasks.push(tauri::async_runtime::spawn(async move {
        if let Ok(l) = TcpListener::from_std(listener) {
            serve_http(l, sh).await;
        }
    }));
    let sh = shared.clone();
    tasks.push(tauri::async_runtime::spawn(async move { serve_ssdp(sh, port).await }));
    let sh = shared.clone();
    tasks.push(tauri::async_runtime::spawn(async move {
        loop {
            notify(&sh, port, "ssdp:alive");
            tokio::time::sleep(Duration::from_secs(600)).await;
        }
    }));
    let sh = shared.clone();
    tasks.push(tauri::async_runtime::spawn(async move {
        let mut was_active = false;
        loop {
            tokio::time::sleep(Duration::from_millis(1000)).await;
            let active = emit_state(&sh);
            if active || was_active {
                was_active = active;
            }
        }
    }));
    log::info!("renderer: \"{name}\" on port {port}");
    Ok(Running { shared, name: name.to_string(), port, tasks })
}

fn stop(running: Running) {
    notify(&running.shared, running.port, "ssdp:byebye");
    for t in running.tasks {
        t.abort();
    }
    // Quiet what it was playing.
    if let Some(p) = running.shared.app.state::<audio::Players>().find(PLAYER_ID) {
        let _ = p.mpv.command("stop", &[]);
    }
    crate::desktop::remote_nowplaying(&running.shared.app, None, None);
}

/// Tells the page what is being cast, for the bar over the mini player. Returns
/// whether something is loaded. An inactive state goes out once at the end.
fn emit_state(sh: &Shared) -> bool {
    let Some(p) = sh.app.state::<audio::Players>().find(PLAYER_ID) else { return false };
    let (uri, meta, dur0, pos0, played) = {
        let st = sh.st.lock().unwrap();
        (st.uri.clone(), st.meta.clone(), st.last_dur, st.last_pos, st.played)
    };
    if uri.is_empty() {
        let _ = sh.app.emit("cast-state", json!({ "active": false }));
        return false;
    }
    let dur = num(&p, "duration").unwrap_or(dur0);
    let pos = num(&p, "time-pos").unwrap_or(pos0);
    let paused = flag(&p, "pause").unwrap_or(true);
    let artist = {
        let a = tag(&meta, "upnp:artist");
        if a.is_empty() { tag(&meta, "dc:creator") } else { a }
    };
    let _ = sh.app.emit(
        "cast-state",
        json!({
            "active": true,
            "title": tag(&meta, "dc:title"),
            "artist": artist,
            "cover": tag(&meta, "upnp:albumArtURI"),
            "playing": !paused && played,
            "position": pos,
            "duration": dur,
        }),
    );
    true
}

/// The cast bar's buttons: play, pause, stop (which ends the cast) and seek.
#[tauri::command]
pub async fn renderer_cmd(app: AppHandle, cmd: String, secs: Option<f64>) -> Result<(), String> {
    let sh = {
        let r = app.state::<Renderer>();
        let g = r.running.lock().unwrap();
        g.as_ref().map(|r| r.shared.clone())
    };
    let Some(sh) = sh else { return Ok(()) };
    let Some(p) = app.state::<audio::Players>().find(PLAYER_ID) else { return Ok(()) };
    match cmd.as_str() {
        "play" => {
            let _ = p.mpv.set_property("pause", false);
            let mut st = sh.st.lock().unwrap();
            st.played = true;
            st.want_play = true;
        }
        "pause" => {
            let _ = p.mpv.set_property("pause", true);
            sh.st.lock().unwrap().want_play = false;
        }
        "seek" => {
            let _ = p.mpv.command("seek", &[&format!("{}", secs.unwrap_or(0.0)), "absolute"]);
        }
        "stop" => {
            let _ = p.mpv.command("stop", &[]);
            {
                let mut st = sh.st.lock().unwrap();
                *st = St { volume: st.volume, muted: st.muted, stopped_by_ctl: true, ..St::default() };
            }
            crate::desktop::remote_nowplaying(&app, None, None);
        }
        _ => {}
    }
    emit_state(&sh);
    Ok(())
}

/// The app's volume, from the page: the renderer's volume follows it.
#[tauri::command]
pub fn renderer_set_volume(app: AppHandle, volume: f64) {
    let v = volume.clamp(0.0, 1.0);
    let renderer = app.state::<Renderer>();
    *renderer.volume.lock().unwrap() = Some(v);
    if let Some(r) = renderer.running.lock().unwrap().as_ref() {
        r.shared.st.lock().unwrap().volume = (v * 100.0).round();
        if let Some(p) = app.state::<audio::Players>().find(PLAYER_ID) {
            p.set_volume(v);
        }
    }
}

// ── SSDP ────────────────────────────────────────────────────────────────────

/// What a search for `st` is answered with, as (ST, USN) pairs.
fn search_targets(uuid: &str, st: &str) -> Vec<(String, String)> {
    let all = [
        "upnp:rootdevice".to_string(),
        format!("uuid:{uuid}"),
        DEVICE_TYPE.to_string(),
        AVT.to_string(),
        RCS.to_string(),
        CMS.to_string(),
    ];
    let usn = |t: &str| {
        if t == format!("uuid:{uuid}") { t.to_string() } else { format!("uuid:{uuid}::{t}") }
    };
    all.iter()
        .filter(|t| st == "ssdp:all" || st == t.as_str())
        .map(|t| (t.clone(), usn(t)))
        .collect()
}

/// The address of this machine as the other side of `peer` sees it.
fn local_ip_for(peer: SocketAddr) -> Option<Ipv4Addr> {
    let s = StdUdp::bind("0.0.0.0:0").ok()?;
    s.connect(peer).ok()?;
    match s.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(ip) => Some(ip),
        _ => None,
    }
}

async fn serve_ssdp(sh: Arc<Shared>, port: u16) {
    let sock = match (|| -> std::io::Result<UdpSocket> {
        let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
        // Other software on the machine listens on 1900 as well.
        s.set_reuse_address(true)?;
        // Windows shares the port with the address alone.
        #[cfg(unix)]
        s.set_reuse_port(true)?;
        s.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, SSDP_PORT)).into())?;
        for ip in interfaces() {
            let _ = s.join_multicast_v4(&MCAST, &ip);
        }
        s.set_multicast_loop_v4(true)?;
        s.set_nonblocking(true)?;
        UdpSocket::from_std(s.into())
    })() {
        Ok(s) => s,
        Err(e) => {
            log::warn!("renderer: SSDP socket: {e}");
            return;
        }
    };
    let mut buf = vec![0u8; 4096];
    loop {
        let Ok((n, from)) = sock.recv_from(&mut buf).await else { continue };
        let text = String::from_utf8_lossy(&buf[..n]).to_string();
        if !text.starts_with("M-SEARCH") {
            continue;
        }
        let header = |name: &str| {
            text.lines()
                .find(|l| l.to_ascii_lowercase().starts_with(&format!("{name}:")))
                .map(|l| l[name.len() + 1..].trim().to_string())
        };
        let Some(st) = header("st") else { continue };
        let targets = search_targets(&sh.uuid, &st);
        if targets.is_empty() {
            continue;
        }
        let Some(ip) = local_ip_for(from) else { continue };
        // A little spread, as the standard asks, so a network of renderers does
        // not answer in one burst.
        let mx: u64 = header("mx").and_then(|v| v.parse().ok()).unwrap_or(1).clamp(1, 3);
        tokio::time::sleep(Duration::from_millis(rand_ms(mx * 300))).await;
        for (st, usn) in targets {
            let reply = format!(
                "HTTP/1.1 200 OK\r\nCACHE-CONTROL: max-age=1800\r\nEXT:\r\nLOCATION: http://{ip}:{port}/description.xml\r\nSERVER: {SERVER}\r\nST: {st}\r\nUSN: {usn}\r\n\r\n"
            );
            let _ = sock.send_to(reply.as_bytes(), from).await;
        }
    }
}

fn rand_ms(max: u64) -> u64 {
    (uuid::Uuid::new_v4().as_u128() % (max as u128 + 1)) as u64
}

/// Announces (or withdraws) the device on every network it is on.
fn notify(sh: &Shared, port: u16, nts: &str) {
    for ip in interfaces() {
        let Ok(s) = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)) else { continue };
        let _ = s.set_multicast_if_v4(&ip);
        let _ = s.set_multicast_loop_v4(true);
        if s.bind(&SocketAddr::from((ip, 0)).into()).is_err() {
            continue;
        }
        let dest: socket2::SockAddr = SocketAddr::from((MCAST, SSDP_PORT)).into();
        for (nt, usn) in search_targets(&sh.uuid, "ssdp:all") {
            let msg = format!(
                "NOTIFY * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nCACHE-CONTROL: max-age=1800\r\nLOCATION: http://{ip}:{port}/description.xml\r\nNT: {nt}\r\nNTS: {nts}\r\nSERVER: {SERVER}\r\nUSN: {usn}\r\n\r\n"
            );
            let _ = s.send_to(msg.as_bytes(), &dest);
        }
    }
}

// ── HTTP ────────────────────────────────────────────────────────────────────

async fn serve_http(listener: TcpListener, sh: Arc<Shared>) {
    loop {
        let Ok((stream, peer)) = listener.accept().await else {
            tokio::time::sleep(Duration::from_millis(50)).await;
            continue;
        };
        // The home network only, whatever the router lets through.
        if !is_local(peer.ip()) {
            continue;
        }
        let sh = sh.clone();
        tauri::async_runtime::spawn(async move {
            let _ = tokio::time::timeout(Duration::from_secs(15), handle_conn(stream, sh)).await;
        });
    }
}

fn is_local(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(ip) => {
            // Private ranges, and 100.64/10, which VPNs such as Tailscale use.
            ip.is_private() || ip.is_loopback() || ip.is_link_local() || (ip.octets()[0] == 100 && ip.octets()[1] & 0xc0 == 64)
        }
        std::net::IpAddr::V6(ip) => ip.is_loopback(),
    }
}

struct Request {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: String,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }
}

async fn read_request(stream: &mut TcpStream) -> Option<Request> {
    let mut data = Vec::new();
    let mut chunk = [0u8; 4096];
    let head_end = loop {
        if let Some(i) = data.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 || data.len() > 1 << 20 {
            return None;
        }
        data.extend_from_slice(&chunk[..n]);
    };
    let head = String::from_utf8_lossy(&data[..head_end]).to_string();
    let mut lines = head.lines();
    let mut first = lines.next()?.split_whitespace();
    let method = first.next()?.to_string();
    let path = first.next()?.to_string();
    let headers: Vec<(String, String)> = lines
        .filter_map(|l| l.split_once(':').map(|(k, v)| (k.trim().to_string(), v.trim().to_string())))
        .collect();
    let len: usize = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.parse().ok())
        .unwrap_or(0);
    // More than any controller sends: not a way to fill the memory.
    if len > 1 << 20 {
        return None;
    }
    let mut body = data[head_end + 4..].to_vec();
    while body.len() < len {
        let n = stream.read(&mut chunk).await.ok()?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..n]);
    }
    Some(Request { method, path, headers, body: String::from_utf8_lossy(&body).to_string() })
}

async fn respond(stream: &mut TcpStream, status: &str, extra: &[(&str, String)], ctype: &str, body: &str) {
    let mut out = format!(
        "HTTP/1.1 {status}\r\nCONTENT-TYPE: {ctype}\r\nCONTENT-LENGTH: {}\r\nEXT:\r\nSERVER: {SERVER}\r\nCONNECTION: close\r\n",
        body.len()
    );
    for (k, v) in extra {
        out.push_str(&format!("{k}: {v}\r\n"));
    }
    out.push_str("\r\n");
    out.push_str(body);
    let _ = stream.write_all(out.as_bytes()).await;
    let _ = stream.shutdown().await;
}

async fn handle_conn(mut stream: TcpStream, sh: Arc<Shared>) {
    let Some(req) = read_request(&mut stream).await else { return };
    let xml = "text/xml; charset=\"utf-8\"";
    match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/description.xml") => respond(&mut stream, "200 OK", &[], xml, &description(&sh)).await,
        ("GET", "/scpd/avt.xml") => respond(&mut stream, "200 OK", &[], xml, &scpd_avt()).await,
        ("GET", "/scpd/rcs.xml") => respond(&mut stream, "200 OK", &[], xml, &scpd_rcs()).await,
        ("GET", "/scpd/cms.xml") => respond(&mut stream, "200 OK", &[], xml, &scpd_cms()).await,
        ("POST", "/ctl/avt") | ("POST", "/ctl/rcs") | ("POST", "/ctl/cms") => {
            let service = match req.path.as_str() {
                "/ctl/avt" => AVT,
                "/ctl/rcs" => RCS,
                _ => CMS,
            };
            let action = req
                .header("soapaction")
                .and_then(|a| a.trim_matches('"').split_once('#').map(|(_, a)| a.to_string()))
                .unwrap_or_default();
            match run_action(&sh, service, &action, &req.body).await {
                Ok(args) => respond(&mut stream, "200 OK", &[], xml, &soap_ok(service, &action, &args)).await,
                Err((code, msg)) => {
                    respond(&mut stream, "500 Internal Server Error", &[], xml, &soap_fault(code, msg)).await
                }
            }
        }
        // Eventing: controllers that poll (the phone) never look at it, and the
        // ones that subscribe get an acknowledgement and no events.
        ("SUBSCRIBE", _) => {
            let sid = format!("uuid:{}", uuid::Uuid::new_v4());
            respond(&mut stream, "200 OK", &[("SID", sid), ("TIMEOUT", "Second-1800".into())], xml, "").await
        }
        ("UNSUBSCRIBE", _) => respond(&mut stream, "200 OK", &[], xml, "").await,
        _ => respond(&mut stream, "404 Not Found", &[], "text/plain", "not found").await,
    }
}

pub(crate) fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

pub(crate) fn unesc(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

fn description(sh: &Shared) -> String {
    format!(
        r#"<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0"><specVersion><major>1</major><minor>0</minor></specVersion>
<device><deviceType>{DEVICE_TYPE}</deviceType><friendlyName>{name}</friendlyName>
<manufacturer>Resonus</manufacturer><modelName>Resonus Desktop</modelName><modelDescription>Resonus Desktop media renderer</modelDescription>
<UDN>uuid:{uuid}</UDN>
<serviceList>
<service><serviceType>{AVT}</serviceType><serviceId>urn:upnp-org:serviceId:AVTransport</serviceId><SCPDURL>/scpd/avt.xml</SCPDURL><controlURL>/ctl/avt</controlURL><eventSubURL>/evt/avt</eventSubURL></service>
<service><serviceType>{RCS}</serviceType><serviceId>urn:upnp-org:serviceId:RenderingControl</serviceId><SCPDURL>/scpd/rcs.xml</SCPDURL><controlURL>/ctl/rcs</controlURL><eventSubURL>/evt/rcs</eventSubURL></service>
<service><serviceType>{CMS}</serviceType><serviceId>urn:upnp-org:serviceId:ConnectionManager</serviceId><SCPDURL>/scpd/cms.xml</SCPDURL><controlURL>/ctl/cms</controlURL><eventSubURL>/evt/cms</eventSubURL></service>
</serviceList></device></root>"#,
        name = esc(&sh.name),
        uuid = sh.uuid
    )
}

/// A service description: its actions, each with its arguments as (name, in/out).
fn scpd(actions: &[(&str, &[(&str, &str)])], vars: &[&str]) -> String {
    let mut x = String::from(
        r#"<?xml version="1.0"?><scpd xmlns="urn:schemas-upnp-org:service-1-0"><specVersion><major>1</major><minor>0</minor></specVersion><actionList>"#,
    );
    for (name, args) in actions {
        x.push_str(&format!("<action><name>{name}</name><argumentList>"));
        for (arg, dir) in *args {
            x.push_str(&format!(
                "<argument><name>{arg}</name><direction>{dir}</direction><relatedStateVariable>{arg}</relatedStateVariable></argument>"
            ));
        }
        x.push_str("</argumentList></action>");
    }
    x.push_str("</actionList><serviceStateTable>");
    for v in vars {
        x.push_str(&format!(r#"<stateVariable sendEvents="no"><name>{v}</name><dataType>string</dataType></stateVariable>"#));
    }
    x.push_str("</serviceStateTable></scpd>");
    x
}

fn scpd_avt() -> String {
    let i = "in";
    let o = "out";
    scpd(
        &[
            ("SetAVTransportURI", &[("InstanceID", i), ("CurrentURI", i), ("CurrentURIMetaData", i)]),
            ("SetNextAVTransportURI", &[("InstanceID", i), ("NextURI", i), ("NextURIMetaData", i)]),
            ("Play", &[("InstanceID", i), ("Speed", i)]),
            ("Pause", &[("InstanceID", i)]),
            ("Stop", &[("InstanceID", i)]),
            ("Seek", &[("InstanceID", i), ("Unit", i), ("Target", i)]),
            ("Previous", &[("InstanceID", i)]),
            ("GetTransportInfo", &[("InstanceID", i), ("CurrentTransportState", o), ("CurrentTransportStatus", o), ("CurrentSpeed", o)]),
            (
                "GetPositionInfo",
                &[("InstanceID", i), ("Track", o), ("TrackDuration", o), ("TrackMetaData", o), ("TrackURI", o), ("RelTime", o), ("AbsTime", o), ("RelCount", o), ("AbsCount", o)],
            ),
            (
                "GetMediaInfo",
                &[("InstanceID", i), ("NrTracks", o), ("MediaDuration", o), ("CurrentURI", o), ("CurrentURIMetaData", o), ("NextURI", o), ("NextURIMetaData", o), ("PlayMedium", o), ("RecordMedium", o), ("WriteStatus", o)],
            ),
            ("GetTransportSettings", &[("InstanceID", i), ("PlayMode", o), ("RecQualityMode", o)]),
            ("GetCurrentTransportActions", &[("InstanceID", i), ("Actions", o)]),
            ("SetPlayMode", &[("InstanceID", i), ("NewPlayMode", i)]),
        ],
        &["InstanceID", "CurrentURI", "CurrentURIMetaData", "NextURI", "NextURIMetaData", "Speed", "Unit", "Target", "CurrentTransportState", "CurrentTransportStatus", "CurrentSpeed", "Track", "TrackDuration", "TrackMetaData", "TrackURI", "RelTime", "AbsTime", "RelCount", "AbsCount", "NrTracks", "MediaDuration", "PlayMedium", "RecordMedium", "WriteStatus", "PlayMode", "RecQualityMode", "Actions", "NewPlayMode"],
    )
}

fn scpd_rcs() -> String {
    let i = "in";
    let o = "out";
    scpd(
        &[
            ("GetVolume", &[("InstanceID", i), ("Channel", i), ("CurrentVolume", o)]),
            ("SetVolume", &[("InstanceID", i), ("Channel", i), ("DesiredVolume", i)]),
            ("GetMute", &[("InstanceID", i), ("Channel", i), ("CurrentMute", o)]),
            ("SetMute", &[("InstanceID", i), ("Channel", i), ("DesiredMute", i)]),
        ],
        &["InstanceID", "Channel", "CurrentVolume", "DesiredVolume", "CurrentMute", "DesiredMute"],
    )
}

fn scpd_cms() -> String {
    let o = "out";
    scpd(
        &[
            ("GetProtocolInfo", &[("Source", o), ("Sink", o)]),
            ("GetCurrentConnectionIDs", &[("ConnectionIDs", o)]),
        ],
        &["Source", "Sink", "ConnectionIDs"],
    )
}

// ── SOAP ────────────────────────────────────────────────────────────────────

fn soap_ok(service: &str, action: &str, args: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:{action}Response xmlns:u="{service}">{args}</u:{action}Response></s:Body></s:Envelope>"#
    )
}

fn soap_fault(code: u32, msg: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>UPnPError</faultstring><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0"><errorCode>{code}</errorCode><errorDescription>{msg}</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>"#
    )
}

/// The text of `<name>…</name>` in a SOAP body, unescaped; None when absent.
fn arg(body: &str, name: &str) -> Option<String> {
    let open = body.find(&format!("<{name}>")).map(|i| (i, name.len() + 2)).or_else(|| {
        let i = body.find(&format!("<{name} "))?;
        let close = body[i..].find('>')?;
        Some((i, close + 1))
    });
    let Some((i, len)) = open else {
        // `<Name/>` is an empty value.
        return body.contains(&format!("<{name}/>")).then(String::new);
    };
    let start = i + len;
    let end = body[start..].find(&format!("</{name}>"))? + start;
    Some(unesc(body[start..end].trim()))
}

pub(crate) fn hms(secs: f64) -> String {
    let t = secs.max(0.0).round() as u64;
    format!("{:02}:{:02}:{:02}", t / 3600, t % 3600 / 60, t % 60)
}

/// "H:MM:SS" or "H:MM:SS.fff" to seconds.
pub(crate) fn parse_hms(s: &str) -> Option<f64> {
    let mut total = 0.0;
    for part in s.trim().split(':') {
        total = total * 60.0 + part.parse::<f64>().ok()?;
    }
    Some(total)
}

fn args(pairs: &[(&str, String)]) -> String {
    pairs.iter().map(|(k, v)| format!("<{k}>{}</{k}>", esc(v))).collect()
}

type ActionResult = Result<String, (u32, &'static str)>;

fn num(p: &Player, name: &str) -> Option<f64> {
    p.mpv.get_property::<f64>(name).ok()
}

fn flag(p: &Player, name: &str) -> Option<bool> {
    p.mpv.get_property::<bool>(name).ok()
}

async fn player(sh: &Shared) -> Result<Arc<Player>, (u32, &'static str)> {
    let p = audio::create_player(&sh.app, PLAYER_ID).await.map_err(|_| (501, "Action Failed"))?;
    // At the volume the app is at, and not at mpv's own 100.
    let v = sh.st.lock().unwrap().volume;
    p.set_volume(v / 100.0);
    Ok(p)
}

fn transport_state(sh: &Shared, p: &Player) -> &'static str {
    let st = sh.st.lock().unwrap();
    if st.uri.is_empty() {
        return "NO_MEDIA_PRESENT";
    }
    // Nothing loaded: never started, ended, or stopped.
    if flag(p, "idle-active").unwrap_or(true) {
        return "STOPPED";
    }
    if num(p, "duration").is_none() {
        // Still opening.
        return if st.want_play { "TRANSITIONING" } else { "STOPPED" };
    }
    if flag(p, "pause").unwrap_or(false) {
        return if st.played { "PAUSED_PLAYBACK" } else { "STOPPED" };
    }
    if flag(p, "core-idle").unwrap_or(false) { "TRANSITIONING" } else { "PLAYING" }
}

/// Moves on to the queued address when playback has gone over to it.
fn adopt_next(sh: &Shared, p: &Player) {
    let mut st = sh.st.lock().unwrap();
    if st.next_uri.is_empty() {
        return;
    }
    if let Ok(path) = p.mpv.get_property::<String>("path") {
        if path == st.next_uri {
            st.uri = std::mem::take(&mut st.next_uri);
            st.meta = std::mem::take(&mut st.next_meta);
            st.last_pos = 0.0;
            st.last_dur = 0.0;
            drop(st);
            publish(sh, "playing", 0.0);
        }
    }
}

fn tag(didl: &str, name: &str) -> String {
    let open = format!("<{name}");
    let Some(i) = didl.find(&open) else { return String::new() };
    let Some(gt) = didl[i..].find('>') else { return String::new() };
    let start = i + gt + 1;
    let Some(end) = didl[start..].find("</") else { return String::new() };
    unesc(didl[start..start + end].trim())
}

/// Tells the desktop's media controls (MPRIS) what is playing and how.
fn publish(sh: &Shared, state: &str, position: f64) {
    let (meta, dur) = {
        let st = sh.st.lock().unwrap();
        (st.meta.clone(), st.last_dur)
    };
    let artist = {
        let a = tag(&meta, "upnp:artist");
        if a.is_empty() { tag(&meta, "dc:creator") } else { a }
    };
    crate::desktop::remote_nowplaying(
        &sh.app,
        Some((tag(&meta, "dc:title"), artist, tag(&meta, "upnp:album"), tag(&meta, "upnp:albumArtURI"), dur * 1000.0)),
        Some((state.to_string(), position)),
    );
}

async fn run_action(sh: &Arc<Shared>, service: &str, action: &str, body: &str) -> ActionResult {
    match service {
        AVT => avt(sh, action, body).await,
        RCS => rcs(sh, action, body).await,
        _ => cms(action),
    }
}

async fn avt(sh: &Arc<Shared>, action: &str, body: &str) -> ActionResult {
    match action {
        "SetAVTransportURI" => {
            let uri = arg(body, "CurrentURI").unwrap_or_default();
            let meta = arg(body, "CurrentURIMetaData").unwrap_or_default();
            // It comes from the network: a stream, never a file or a device.
            if !uri.is_empty() && !crate::access::is_stream(&uri) {
                return Err((716, "Resource not found"));
            }
            let p = player(sh).await?;
            // The app's own player gives way.
            let _ = sh.app.emit("media-command", json!({ "cmd": "pause" }));
            let _ = p.mpv.set_property("pause", true);
            if uri.is_empty() {
                let _ = p.mpv.command("stop", &[]);
            } else {
                p.mpv.command("loadfile", &[&uri, "replace"]).map_err(|_| (716, "Resource not found"))?;
            }
            *p_next(&p) = false;
            {
                let mut st = sh.st.lock().unwrap();
                *st = St { uri: uri.clone(), meta, volume: st.volume, muted: st.muted, ..St::default() };
            }
            if uri.is_empty() {
                crate::desktop::remote_nowplaying(&sh.app, None, None);
            } else {
                publish(sh, "paused", 0.0);
            }
            Ok(String::new())
        }
        "SetNextAVTransportURI" => {
            let uri = arg(body, "NextURI").unwrap_or_default();
            let meta = arg(body, "NextURIMetaData").unwrap_or_default();
            if !uri.is_empty() && !crate::access::is_stream(&uri) {
                return Err((716, "Resource not found"));
            }
            let p = player(sh).await?;
            // Clears what is queued and leaves what plays.
            let _ = p.mpv.command("playlist-clear", &[]);
            *p_next(&p) = !uri.is_empty();
            if !uri.is_empty() {
                p.mpv.command("loadfile", &[&uri, "append"]).map_err(|_| (716, "Resource not found"))?;
            }
            let mut st = sh.st.lock().unwrap();
            st.next_uri = uri;
            st.next_meta = meta;
            Ok(String::new())
        }
        "Play" => {
            let p = player(sh).await?;
            if sh.st.lock().unwrap().uri.is_empty() {
                return Err((701, "Transition not available"));
            }
            // Played to the end and asked to play again: from the start.
            if flag(&p, "idle-active").unwrap_or(false) {
                let uri = sh.st.lock().unwrap().uri.clone();
                let _ = p.mpv.command("loadfile", &[&uri, "replace"]);
            }
            let _ = p.mpv.set_property("pause", false);
            {
                let mut st = sh.st.lock().unwrap();
                st.played = true;
                st.want_play = true;
                st.stopped_by_ctl = false;
            }
            publish(sh, "playing", num(&p, "time-pos").unwrap_or(0.0));
            Ok(String::new())
        }
        "Pause" => {
            let p = player(sh).await?;
            let _ = p.mpv.set_property("pause", true);
            sh.st.lock().unwrap().want_play = false;
            publish(sh, "paused", num(&p, "time-pos").unwrap_or(0.0));
            Ok(String::new())
        }
        "Stop" => {
            let p = player(sh).await?;
            let _ = p.mpv.command("stop", &[]);
            {
                let mut st = sh.st.lock().unwrap();
                st.want_play = false;
                st.played = false;
                st.stopped_by_ctl = true;
                st.last_pos = 0.0;
            }
            publish(sh, "paused", 0.0);
            Ok(String::new())
        }
        "Seek" => {
            let unit = arg(body, "Unit").unwrap_or_default();
            let target = arg(body, "Target").unwrap_or_default();
            let secs = match unit.as_str() {
                "REL_TIME" | "ABS_TIME" => parse_hms(&target).ok_or((402, "Invalid args"))?,
                "TRACK_NR" => 0.0,
                _ => return Err((710, "Seek mode not supported")),
            };
            let p = player(sh).await?;
            // A seek right after SetAVTransportURI: wait for the file to open.
            for _ in 0..30 {
                if num(&p, "duration").is_some() {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            p.mpv
                .command("seek", &[&format!("{secs}"), "absolute"])
                .map_err(|_| (711, "Illegal seek target"))?;
            Ok(String::new())
        }
        "Previous" => {
            let p = player(sh).await?;
            let _ = p.mpv.command("seek", &["0", "absolute"]);
            Ok(String::new())
        }
        "SetPlayMode" => Ok(String::new()),
        "GetTransportInfo" => {
            let p = player(sh).await?;
            let state = transport_state(sh, &p);
            Ok(args(&[
                ("CurrentTransportState", state.into()),
                ("CurrentTransportStatus", "OK".into()),
                ("CurrentSpeed", "1".into()),
            ]))
        }
        "GetPositionInfo" => {
            let p = player(sh).await?;
            adopt_next(sh, &p);
            let idle = flag(&p, "idle-active").unwrap_or(true);
            let mut st = sh.st.lock().unwrap();
            if let Some(d) = num(&p, "duration") {
                st.last_dur = d;
            }
            if let Some(t) = num(&p, "time-pos") {
                st.last_pos = t;
            }
            // Ended by itself: the clock stays at the end, which is how the
            // phone knows it ended. Stopped by the controller: back at zero.
            let pos = if idle && !st.uri.is_empty() {
                if st.stopped_by_ctl { 0.0 } else { st.last_dur }
            } else {
                st.last_pos
            };
            Ok(args(&[
                ("Track", if st.uri.is_empty() { "0" } else { "1" }.into()),
                ("TrackDuration", hms(st.last_dur)),
                ("TrackMetaData", st.meta.clone()),
                ("TrackURI", st.uri.clone()),
                ("RelTime", hms(pos)),
                ("AbsTime", hms(pos)),
                ("RelCount", "2147483647".into()),
                ("AbsCount", "2147483647".into()),
            ]))
        }
        "GetMediaInfo" => {
            let st = sh.st.lock().unwrap();
            Ok(args(&[
                ("NrTracks", if st.uri.is_empty() { "0" } else { "1" }.into()),
                ("MediaDuration", hms(st.last_dur)),
                ("CurrentURI", st.uri.clone()),
                ("CurrentURIMetaData", st.meta.clone()),
                ("NextURI", st.next_uri.clone()),
                ("NextURIMetaData", st.next_meta.clone()),
                ("PlayMedium", "NETWORK".into()),
                ("RecordMedium", "NOT_IMPLEMENTED".into()),
                ("WriteStatus", "NOT_IMPLEMENTED".into()),
            ]))
        }
        "GetTransportSettings" => {
            Ok(args(&[("PlayMode", "NORMAL".into()), ("RecQualityMode", "NOT_IMPLEMENTED".into())]))
        }
        "GetCurrentTransportActions" => Ok(args(&[("Actions", "Play,Pause,Stop,Seek,Previous".into())])),
        _ => Err((401, "Invalid Action")),
    }
}

/// Whether a track is queued behind the current one, as the audio engine
/// tracks it (an end of file with one queued is a join, not the end).
fn p_next(p: &Player) -> std::sync::MutexGuard<'_, bool> {
    p.next_queued.lock().unwrap()
}

async fn rcs(sh: &Arc<Shared>, action: &str, body: &str) -> ActionResult {
    match action {
        "GetVolume" => {
            let v = sh.st.lock().unwrap().volume;
            Ok(args(&[("CurrentVolume", format!("{}", v as u32))]))
        }
        "SetVolume" => {
            let v: f64 = arg(body, "DesiredVolume").and_then(|v| v.parse().ok()).ok_or((402, "Invalid args"))?;
            let v = v.clamp(0.0, 100.0);
            sh.st.lock().unwrap().volume = v;
            if let Some(p) = sh.app.state::<audio::Players>().find(PLAYER_ID) {
                p.set_volume(v / 100.0);
            }
            // The app's volume slider follows.
            let _ = sh.app.emit("media-command", json!({ "cmd": "setVolume", "value": v / 100.0 }));
            Ok(String::new())
        }
        "GetMute" => Ok(args(&[("CurrentMute", if sh.st.lock().unwrap().muted { "1" } else { "0" }.into())])),
        "SetMute" => {
            let on = arg(body, "DesiredMute").is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"));
            sh.st.lock().unwrap().muted = on;
            if let Some(p) = sh.app.state::<audio::Players>().find(PLAYER_ID) {
                let _ = p.mpv.set_property("mute", on);
            }
            Ok(String::new())
        }
        _ => Err((401, "Invalid Action")),
    }
}

fn cms(action: &str) -> ActionResult {
    match action {
        "GetProtocolInfo" => Ok(args(&[
            ("Source", String::new()),
            (
                "Sink",
                ["mpeg", "flac", "ogg", "mp4", "x-wav", "aac", "x-m4a", "opus", "x-flac"]
                    .iter()
                    .map(|t| format!("http-get:*:audio/{t}:*"))
                    .collect::<Vec<_>>()
                    .join(","),
            ),
        ])),
        "GetCurrentConnectionIDs" => Ok(args(&[("ConnectionIDs", "0".into())])),
        _ => Err((401, "Invalid Action")),
    }
}
