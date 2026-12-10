//! The audio engine: libmpv behind the `AudioPlayer` API of expo-audio.
//!
//! Resonus builds its playback on expo-audio players (patched, on Android, for
//! gapless and the lock screen). Each JS player is one mpv instance here:
//!
//! - gapless is mpv's own playlist: `setNextSource` appends, mpv joins the two,
//!   and the jump is reported as a `transition`;
//! - crossfade stays in JS, which runs two players and ramps their volumes;
//! - position, duration and the play/buffer state come back as `audio-state`
//!   events, which `desktop/shims/expo-audio.ts` turns into expo's `AudioStatus`.
//!
//! One thread per player reads mpv's events. It owns its own client handle, so
//! commands from Tauri never wait on it.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use libmpv2::{Format, Mpv, events::Event, events::PropertyData, mpv_end_file_reason};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

/// What the engine knows about one player; sent to JS as `audio-state`.
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct Snapshot {
    id: String,
    position: f64,
    duration: f64,
    paused: bool,
    /// mpv has nothing to output right now (loading, or stalled).
    core_idle: bool,
    /// Waiting for the network to fill the cache.
    cache_stall: bool,
    loaded: bool,
    /// One-shot: the last track ended and nothing is queued behind it.
    finished: bool,
    /// One-shot: playback moved on to the track queued with `audio_set_next`.
    transition: bool,
    error: Option<String>,
}

struct Player {
    mpv: Mpv,
    /// Is a track queued behind the current one? Tells an end of file that is
    /// the end of playback from one that is only the join.
    next_queued: Mutex<bool>,
}

#[derive(Default)]
pub struct Players(Mutex<HashMap<String, Arc<Player>>>);

impl Players {
    fn get(&self, id: &str) -> Result<Arc<Player>, String> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or_else(|| format!("no audio player '{id}'"))
    }
}

fn s<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn emit(app: &AppHandle, snap: &mut Snapshot) {
    let _ = app.emit("audio-state", snap.clone());
    // The one-shots are told once.
    snap.finished = false;
    snap.transition = false;
}

fn run_events(app: AppHandle, id: String, ev: Mpv, player: Arc<Player>) {
    for (n, (name, fmt)) in [
        ("time-pos", Format::Double),
        ("duration", Format::Double),
        ("pause", Format::Flag),
        ("core-idle", Format::Flag),
        ("paused-for-cache", Format::Flag),
    ]
    .into_iter()
    .enumerate()
    {
        let _ = ev.observe_property(name, fmt, n as u64 + 1);
    }

    let mut snap = Snapshot { id, paused: true, core_idle: true, ..Default::default() };
    let mut dirty = false;
    let mut last = Instant::now();

    loop {
        let mut now = false;
        match ev.wait_event(0.1) {
            Some(Ok(Event::Shutdown)) => break,
            Some(Ok(Event::PropertyChange { name, change, .. })) => {
                match (name, change) {
                    ("time-pos", PropertyData::Double(v)) => {
                        snap.position = v;
                        // Paused, the position only moves on a seek or when the
                        // pause settles on its exact spot: tell it at once, so a
                        // paused player does not creep afterwards.
                        if snap.paused {
                            now = true;
                        }
                    }
                    ("time-pos", PropertyData::None) => {}
                    ("duration", PropertyData::Double(v)) => snap.duration = v,
                    ("duration", PropertyData::None) => snap.duration = 0.0,
                    ("pause", PropertyData::Flag(v)) => {
                        snap.paused = v;
                        now = true;
                    }
                    ("core-idle", PropertyData::Flag(v)) => {
                        snap.core_idle = v;
                        now = true;
                    }
                    ("paused-for-cache", PropertyData::Flag(v)) => {
                        snap.cache_stall = v;
                        now = true;
                    }
                    _ => {}
                }
                dirty = true;
            }
            Some(Ok(Event::StartFile)) => {
                snap.loaded = false;
                snap.error = None;
                snap.position = 0.0;
                snap.duration = 0.0;
                now = true;
            }
            Some(Ok(Event::FileLoaded)) => {
                snap.loaded = true;
                now = true;
            }
            Some(Ok(Event::PlaybackRestart)) => now = true,
            Some(Ok(Event::EndFile(reason))) => {
                if reason == mpv_end_file_reason::Eof {
                    let mut queued = player.next_queued.lock().unwrap();
                    if *queued {
                        *queued = false;
                        snap.transition = true;
                    } else {
                        snap.finished = true;
                        snap.loaded = false;
                    }
                    now = true;
                } else if reason == mpv_end_file_reason::Error {
                    snap.error = Some("Playback failed".into());
                    snap.loaded = false;
                    now = true;
                }
                // Stop and Quit are our own `replace` and `remove`.
            }
            _ => {}
        }
        if now || (dirty && last.elapsed() >= Duration::from_millis(250)) {
            emit(&app, &mut snap);
            dirty = false;
            last = Instant::now();
        }
    }
}

/// Sets the request headers for what loads next. One item at a time with
/// `change-list append`, which takes the value as it is: building one string
/// would need escaping for the commas and semicolons tokens are full of.
fn apply_headers(p: &Player, headers: &HashMap<String, String>) -> Result<(), String> {
    p.mpv.command("change-list", &["http-header-fields", "clr", ""]).map_err(s)?;
    for (k, v) in headers {
        let line = format!("{k}: {v}");
        p.mpv
            .command("change-list", &["http-header-fields", "append", &line])
            .map_err(s)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn audio_create(
    app: AppHandle,
    state: State<'_, Players>,
    id: String,
) -> Result<(), String> {
    let player = tauri::async_runtime::spawn_blocking(|| {
        // mpv refuses to start unless numbers parse the C way; GTK has set the
        // process locale by now.
        unsafe { libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr()) };
        let mpv = Mpv::with_initializer(|init| {
            // Audio only, and none of the command-line player's own habits.
            init.set_property("vid", "no")?;
            init.set_property("audio-display", "no")?;
            init.set_property("idle", "yes")?;
            init.set_property("pause", true)?;
            init.set_property("terminal", "no")?;
            init.set_property("input-default-bindings", "no")?;
            init.set_property("input-vo-keyboard", "no")?;
            init.set_property("osc", "no")?;
            init.set_property("ytdl", "no")?;
            init.set_property("load-scripts", "no")?;
            init.set_property("audio-client-name", "Resonus Desktop")?;
            init.set_property("user-agent", "Resonus Desktop")?;
            init.set_property("gapless-audio", "yes")?;
            init.set_property("prefetch-playlist", "yes")?;
            init.set_property("network-timeout", 20i64)?;
            init.set_property("cache", "yes")?;
            init.set_property("volume-max", 100i64)?;
            Ok(())
        })
        .map_err(s)?;
        Ok::<_, String>(Arc::new(Player { mpv, next_queued: Mutex::new(false) }))
    })
    .await
    .map_err(s)??;

    let ev = player.mpv.create_client(None).map_err(s)?;
    let (app2, id2, p2) = (app.clone(), id.clone(), player.clone());
    std::thread::Builder::new()
        .name(format!("audio-events-{id}"))
        .spawn(move || run_events(app2, id2, ev, p2))
        .map_err(s)?;

    state.0.lock().unwrap().insert(id, player);
    Ok(())
}

/// `uri: None` stops and empties the player (expo's `replace(null)`).
#[tauri::command]
pub async fn audio_load(
    state: State<'_, Players>,
    id: String,
    uri: Option<String>,
    headers: HashMap<String, String>,
) -> Result<(), String> {
    let p = state.get(&id)?;
    *p.next_queued.lock().unwrap() = false;
    match uri {
        Some(uri) => {
            apply_headers(&p, &headers)?;
            p.mpv.command("loadfile", &[&uri, "replace"]).map_err(s)
        }
        None => p.mpv.command("stop", &[]).map_err(s),
    }
}

#[tauri::command]
pub async fn audio_set_next(
    state: State<'_, Players>,
    id: String,
    uri: String,
    headers: HashMap<String, String>,
) -> Result<(), String> {
    let p = state.get(&id)?;
    // Only one track waits behind the current one.
    p.mpv.command("playlist-clear", &[]).map_err(s)?;
    apply_headers(&p, &headers)?;
    p.mpv.command("loadfile", &[&uri, "append"]).map_err(s)?;
    *p.next_queued.lock().unwrap() = true;
    Ok(())
}

#[tauri::command]
pub async fn audio_clear_next(state: State<'_, Players>, id: String) -> Result<(), String> {
    let p = state.get(&id)?;
    p.mpv.command("playlist-clear", &[]).map_err(s)?;
    *p.next_queued.lock().unwrap() = false;
    Ok(())
}

#[tauri::command]
pub async fn audio_set_paused(
    state: State<'_, Players>,
    id: String,
    paused: bool,
) -> Result<(), String> {
    state.get(&id)?.mpv.set_property("pause", paused).map_err(s)
}

#[tauri::command]
pub async fn audio_seek(state: State<'_, Players>, id: String, seconds: f64) -> Result<(), String> {
    let t = format!("{}", seconds.max(0.0));
    state.get(&id)?.mpv.command("seek", &[&t, "absolute"]).map_err(s)
}

/// 0.0 to 1.0, like expo-audio.
#[tauri::command]
pub async fn audio_set_volume(
    state: State<'_, Players>,
    id: String,
    volume: f64,
) -> Result<(), String> {
    state
        .get(&id)?
        .mpv
        .set_property("volume", (volume.clamp(0.0, 1.0) * 100.0).round())
        .map_err(s)
}

#[tauri::command]
pub async fn audio_set_rate(
    state: State<'_, Players>,
    id: String,
    rate: f64,
    correct_pitch: bool,
) -> Result<(), String> {
    let p = state.get(&id)?;
    p.mpv.set_property("audio-pitch-correction", correct_pitch).map_err(s)?;
    p.mpv.set_property("speed", rate.clamp(0.1, 4.0)).map_err(s)
}

#[tauri::command]
pub async fn audio_set_loop(state: State<'_, Players>, id: String, on: bool) -> Result<(), String> {
    state
        .get(&id)?
        .mpv
        .set_property("loop-file", if on { "inf" } else { "no" })
        .map_err(s)
}

#[tauri::command]
pub async fn audio_remove(state: State<'_, Players>, id: String) -> Result<(), String> {
    let removed = state.0.lock().unwrap().remove(&id);
    if let Some(p) = removed {
        // Ends the event thread too: it gets Shutdown and drops its handle.
        let _ = p.mpv.command("quit", &[]);
    }
    Ok(())
}
