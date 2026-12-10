/**
 * Resonus Desktop's own settings (tray, media keys, window, shortcuts).
 *
 * They live in a JSON file that Rust reads before any page exists (the window
 * itself depends on them), so this store mirrors that file: it loads it at
 * start and writes every change back, and Rust applies the change at once.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';

export type DesktopSettings = {
  /** Media keys and the desktop's media widgets (MPRIS). */
  mpris: boolean;
  trayIcon: boolean;
  /** The close button hides the window to the tray instead of quitting. */
  closeToTray: boolean;
  startMinimized: boolean;
  /** Size and position come back as they were left. */
  rememberWindow: boolean;
  alwaysOnTop: boolean;
  keyboardShortcuts: boolean;
  seekStepSec: number;
  /** Percent of full volume per key press. */
  volumeStep: number;
  /** mpv's device name; 'auto' is the system's choice. */
  audioDevice: string;
  /** A volume slider above the mini player. */
  showVolume: boolean;
  /** Show up as a place to cast to in the phone's Output sheet. */
  renderer: boolean;
  rendererName: string;
  /** Owned by the app; kept so a save from here does not lose it. */
  rendererUuid: string;
  /** Look for a new version at start. */
  updateCheck: boolean;
  /** A read-only GitHub token for the private repository. */
  updateToken: string;
  /** List the app in the application menu and search (AppImage only). */
  appMenuEntry: boolean;
};

/** Set once the app has rendered. Commands that reach the player store before
 *  then (a cast arriving at startup) load it too early and break the page. */
export const appReady = { value: false };

/** True only inside the Tauri window, not in a plain browser or on a phone. */
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// The same defaults as `DesktopSettings::default()` in src-tauri/src/desktop.rs.
const DEFAULTS: DesktopSettings = {
  mpris: true,
  trayIcon: true,
  closeToTray: false,
  startMinimized: false,
  rememberWindow: true,
  alwaysOnTop: false,
  keyboardShortcuts: true,
  seekStepSec: 5,
  volumeStep: 5,
  audioDevice: 'auto',
  showVolume: true,
  renderer: true,
  rendererName: 'Resonus Desktop',
  rendererUuid: '',
  updateCheck: true,
  updateToken: '',
  appMenuEntry: true,
};

type Store = {
  settings: DesktopSettings;
  set: (patch: Partial<DesktopSettings>) => void;
};

export const useDesktopSettings = create<Store>((set, get) => ({
  settings: DEFAULTS,
  set: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    if (isDesktop) void invoke('desktop_set_settings', { settings });
  },
}));

if (isDesktop) {
  void invoke<DesktopSettings>('desktop_get_settings').then((settings) =>
    useDesktopSettings.setState({ settings }),
  );
  void listen<DesktopSettings>('desktop-settings', (e) =>
    useDesktopSettings.setState({ settings: e.payload }),
  );
}
