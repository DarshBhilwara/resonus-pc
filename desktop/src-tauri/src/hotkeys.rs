//! Global hotkeys: keys that reach the player from any window, a game included.
//!
//! On KDE Plasma they are registered with its own shortcut service
//! (KGlobalAccel), which works on Wayland and on X11, needs no permission
//! dialog, and lists them in System Settings too. On any other desktop under
//! X11 the keys are grabbed the classic way. Other Wayland desktops do not let
//! an app do either, and the settings say so. Windows takes the classic way.
//!
//! What a key does goes to the page as a `media-command`, the same way as the
//! tray's menu.

use std::{collections::BTreeMap, str::FromStr, sync::Mutex};

use global_hotkey::{GlobalHotKeyEvent, GlobalHotKeyManager, HotKeyState, hotkey::HotKey};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
#[cfg(target_os = "linux")]
use zbus::{blocking::Connection, zvariant::OwnedObjectPath};

/// Every action and the keys it starts with.
pub const DEFAULTS: [(&str, &str); 8] = [
    ("toggle", "Ctrl+Alt+P"),
    ("next", "Ctrl+Alt+N"),
    ("previous", "Ctrl+Alt+B"),
    ("volumeUp", "Ctrl+Alt+Up"),
    ("volumeDown", "Ctrl+Alt+Down"),
    ("favorite", "Ctrl+Alt+F"),
    ("showWindow", "Ctrl+Alt+R"),
    ("miniWindow", "Ctrl+Alt+M"),
];

/// How they are called in System Settings.
#[cfg(target_os = "linux")]
fn label(action: &str) -> &'static str {
    match action {
        "toggle" => "Play / pause",
        "next" => "Next song",
        "previous" => "Previous song",
        "volumeUp" => "Volume up",
        "volumeDown" => "Volume down",
        "favorite" => "Add to or remove from favorites",
        "showWindow" => "Show / hide window",
        _ => "Mini window",
    }
}

#[cfg(target_os = "linux")]
const COMPONENT: &str = "resonus-desktop";

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    /// "kde", "x11", or "none" where the desktop offers no way.
    backend: &'static str,
    /// Actions whose keys could not be had: another program has them.
    taken: Vec<String>,
}

#[derive(Default)]
pub struct Hotkeys {
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    status: HotkeyStatus,
    applied: Option<(bool, BTreeMap<String, String>)>,
    #[cfg(target_os = "linux")]
    kde: Option<Connection>,
    x11: Option<(X11, Vec<HotKey>)>,
}

struct X11(GlobalHotKeyManager);
// SAFETY: the manager only holds a channel to its own thread; it is always used
// from behind the mutex above.
unsafe impl Send for X11 {}

fn act(app: &AppHandle, action: &str) {
    if action == "showWindow" {
        crate::desktop::toggle_window(app);
    } else {
        let _ = app.emit("media-command", serde_json::json!({ "cmd": action }));
    }
}

#[cfg(target_os = "linux")]
mod kde {
    use super::*;

// ── KDE ─────────────────────────────────────────────────────────────────────

/// Qt's number for a combination like "Ctrl+Alt+P". None when it is not one.
pub(super) fn qt_key(keys: &str) -> Option<i32> {
    let mut code: u32 = 0;
    let mut key = None;
    for part in keys.split('+') {
        match part {
            "Ctrl" => code |= 0x0400_0000,
            "Shift" => code |= 0x0200_0000,
            "Alt" => code |= 0x0800_0000,
            "Meta" => code |= 0x1000_0000,
            k => {
                key = Some(match k {
                    "Space" => 0x20,
                    "Insert" => 0x0100_0006,
                    "Delete" => 0x0100_0007,
                    "Home" => 0x0100_0010,
                    "End" => 0x0100_0011,
                    "Left" => 0x0100_0012,
                    "Up" => 0x0100_0013,
                    "Right" => 0x0100_0014,
                    "Down" => 0x0100_0015,
                    "PageUp" => 0x0100_0016,
                    "PageDown" => 0x0100_0017,
                    k if k.len() == 1 && k.as_bytes()[0].is_ascii_graphic() => {
                        k.as_bytes()[0].to_ascii_uppercase() as u32
                    }
                    k => match k.strip_prefix('F').and_then(|n| n.parse::<u32>().ok()) {
                        Some(n @ 1..=24) => 0x0100_002f + n,
                        _ => return None,
                    },
                })
            }
        }
    }
    key.map(|k| (code | k) as i32)
}

fn accel<B: serde::Serialize + zbus::zvariant::DynamicType, R>(c: &Connection, method: &str, body: &B) -> zbus::Result<R>
where
    R: for<'d> zbus::zvariant::DynamicDeserialize<'d>,
{
    c.call_method(Some("org.kde.kglobalaccel"), "/kglobalaccel", Some("org.kde.KGlobalAccel"), method, body)?
        .body()
        .deserialize()
}

/// Connects to KDE's service and starts listening for the keys.
pub(super) fn kde_connect(app: &AppHandle) -> Option<Connection> {
    let c = Connection::session().ok()?;
    let dbus = zbus::blocking::fdo::DBusProxy::new(&c).ok()?;
    let name = "org.kde.kglobalaccel".try_into().ok()?;
    // Running already on Plasma; elsewhere it could be started on request, but
    // it would be of no use there.
    if !dbus.name_has_owner(name).unwrap_or(false) {
        return None;
    }
    // The component exists once it has an action.
    accel::<_, ()>(&c, "doRegister", &(action_id("toggle"),)).ok()?;
    let path: OwnedObjectPath = accel(&c, "getComponent", &(COMPONENT,)).ok()?;
    let proxy = zbus::blocking::Proxy::new(
        &c,
        "org.kde.kglobalaccel",
        path,
        "org.kde.kglobalaccel.Component",
    )
    .ok()?;
    let pressed = proxy.receive_signal("globalShortcutPressed").ok()?;
    let app = app.clone();
    std::thread::Builder::new()
        .name("hotkeys".into())
        .spawn(move || {
            for msg in pressed {
                if let Ok((component, action, _at)) = msg.body().deserialize::<(String, String, i64)>()
                    && component == COMPONENT
                {
                    act(&app, &action);
                }
            }
        })
        .ok()?;
    Some(c)
}

fn action_id(action: &str) -> Vec<String> {
    [COMPONENT, action, "Resonus Desktop", label(action)].map(String::from).to_vec()
}

/// Gives an action its keys. False when somebody else has them.
pub(super) fn kde_set(c: &Connection, action: &str, keys: &str) -> bool {
    /// "These are in use now" and "take these, not the ones you remember".
    const SET_PRESENT: u32 = 2;
    const NO_AUTOLOADING: u32 = 4;
    let id = action_id(action);
    let wanted: Vec<i32> = qt_key(keys).into_iter().collect();
    if accel::<_, ()>(c, "doRegister", &(&id,)).is_err() {
        return false;
    }
    let got: zbus::Result<Vec<i32>> =
        accel(c, "setShortcut", &(&id, &wanted, SET_PRESENT | NO_AUTOLOADING));
    got.is_ok_and(|got| wanted.iter().all(|k| got.contains(k)))
}
}
#[cfg(target_os = "linux")]
use kde::*;

// ── Both ────────────────────────────────────────────────────────────────────

/// Applies the settings: registers what is on, lets go of the rest.
pub fn apply(app: &AppHandle, enabled: bool, wanted: &BTreeMap<String, String>) {
    let hotkeys = app.state::<Hotkeys>();
    let mut st = hotkeys.state.lock().unwrap();
    let now = (enabled, wanted.clone());
    // Called at every change of any setting.
    if st.applied.as_ref() == Some(&now) || (!enabled && st.applied.is_none()) {
        return;
    }
    st.applied = Some(now);
    let keys_of = |a: &str| if enabled { wanted.get(a).cloned().unwrap_or_default() } else { String::new() };
    let mut taken = vec![];

    #[cfg(target_os = "linux")]
    if st.x11.is_none() {
        if st.kde.is_none() {
            st.kde = kde_connect(app);
        }
        if let Some(c) = &st.kde {
        // All let go first, so two actions can trade keys.
        for (action, _) in DEFAULTS {
            kde_set(c, action, "");
        }
        for (action, _) in DEFAULTS {
            let keys = keys_of(action);
            if !keys.is_empty() && !kde_set(c, action, &keys) {
                taken.push(action.to_string());
            }
        }
            st.status = HotkeyStatus { backend: "kde", taken };
            let _ = app.emit("hotkeys-status", st.status.clone());
            return;
        }
    }
    if std::env::var("XDG_SESSION_TYPE").as_deref() == Ok("wayland") || std::env::var_os("WAYLAND_DISPLAY").is_some() {
        st.status = HotkeyStatus { backend: "none", taken };
    } else {
        if st.x11.is_none() {
            st.x11 = GlobalHotKeyManager::new().ok().map(|m| (X11(m), vec![]));
        }
        let Some((manager, held)) = st.x11.as_mut() else {
            st.status = HotkeyStatus { backend: "none", taken };
            return;
        };
        let _ = manager.0.unregister_all(held);
        held.clear();
        let mut actions = BTreeMap::new();
        for (action, _) in DEFAULTS {
            let keys = keys_of(action);
            if keys.is_empty() {
                continue;
            }
            match HotKey::from_str(&keys.replace("Meta", "Super")) {
                Ok(k) if manager.0.register(k).is_ok() => {
                    actions.insert(k.id(), action);
                    held.push(k);
                }
                _ => taken.push(action.to_string()),
            }
        }
        let handle = app.clone();
        *X11_ACTIONS.lock().unwrap() = actions;
        GlobalHotKeyEvent::set_event_handler(Some(move |e: GlobalHotKeyEvent| {
            if e.state == HotKeyState::Pressed
                && let Some(action) = X11_ACTIONS.lock().unwrap().get(&e.id).copied()
            {
                act(&handle, action);
            }
        }));
        st.status = HotkeyStatus { backend: "x11", taken };
    }
    let _ = app.emit("hotkeys-status", st.status.clone());
}

/// The crate takes one handler for good, so what it looks up lives outside it.
static X11_ACTIONS: Mutex<BTreeMap<u32, &'static str>> = Mutex::new(BTreeMap::new());

#[tauri::command]
pub fn hotkeys_status(h: tauri::State<'_, Hotkeys>) -> HotkeyStatus {
    h.state.lock().unwrap().status.clone()
}

/// The keys every action starts with, for the settings' "Reset".
#[tauri::command]
pub fn hotkeys_defaults() -> BTreeMap<&'static str, &'static str> {
    DEFAULTS.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn keys_become_qts_numbers() {
        assert_eq!(qt_key("Ctrl+Alt+P"), Some(0x0c00_0050));
        assert_eq!(qt_key("Meta+F5"), Some(0x1100_0034));
        assert_eq!(qt_key("Ctrl+Alt+Up"), Some(0x0d00_0013));
        assert_eq!(qt_key("Ctrl+Alt"), None);
        assert_eq!(qt_key("Ctrl+Nonsense"), None);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn every_default_is_a_key_both_ways_know() {
        for (action, keys) in DEFAULTS {
            assert!(qt_key(keys).is_some(), "{action}");
            assert!(HotKey::from_str(keys).is_ok(), "{action}");
        }
    }
}
