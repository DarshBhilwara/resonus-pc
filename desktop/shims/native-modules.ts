/**
 * The app's Android native modules, where the desktop has an equivalent.
 *
 * Registered with ./require-native-module.ts, which stands in for expo-modules-core's
 * own (metro-desktop.js), so the app's `requireOptionalNativeModule('Name')`
 * finds them and nothing in it has to change. A module not registered stays
 * absent, as in any build without it.
 *
 * Imported by ./boot.ts before the app's modules are evaluated.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { registry } from './require-native-module';

const inWebview = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// ── AudioEq: an equalizer on the engine ─────────────────────────────────────

/** Ten bands, an octave apart. */
const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
/** Gain range in millibels (100 mB = 1 dB), as the Android effect reports it. */
const RANGE = 1200;

/** Presets in dB per band. */
const PRESETS: [string, number[]][] = [
  ['Flat', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['Bass boost', [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
  ['Treble boost', [0, 0, 0, 0, 0, 1, 2, 4, 5, 6]],
  ['Vocal', [-2, -2, -1, 1, 3, 3, 2, 0, -1, -2]],
  ['Rock', [4, 3, 2, 0, -1, -1, 1, 3, 4, 4]],
  ['Classical', [3, 2, 1, 0, 0, 0, -1, 0, 2, 3]],
  ['Electronic', [5, 4, 1, 0, -2, 2, 1, 2, 4, 5]],
];

let enabled = false;
let levels: number[] = BANDS.map(() => 0);

function applyEq() {
  void invoke('audio_set_eq', {
    bands: BANDS.map((hz, i) => [hz, (levels[i] ?? 0) / 100]),
    enabled,
  });
}

const AudioEq = {
  getInfo: () => ({
    supported: true,
    bands: BANDS.map((centerFreq, index) => ({ index, centerFreq })),
    minLevel: -RANGE,
    maxLevel: RANGE,
    presets: PRESETS.map(([name]) => name),
  }),
  // The effect is global in the engine, so there is no session to attach.
  attach: (_sessionId: number) => {},
  detach: (_sessionId: number) => {},
  setEnabled: (on: boolean) => {
    enabled = on;
    applyEq();
  },
  setBandLevels: (millibels: number[]) => {
    levels = BANDS.map((_, i) => millibels[i] ?? 0);
    applyEq();
  },
  setBandLevel: (band: number, millibels: number) => {
    levels[band] = millibels;
    applyEq();
  },
  usePreset: (preset: number) => {
    levels = (PRESETS[preset]?.[1] ?? PRESETS[0][1]).map((db) => db * 100);
    applyEq();
    return levels;
  },
  getBandLevels: () => levels,
};

if (inWebview) registry.AudioEq = AudioEq;

// ── DiscordPresence: the status on the user's Discord profile ───────────────

if (inWebview) {
  registry.DiscordPresence = {
    // Whether Discord runs is found out on sending; the status line says it.
    isInstalled: () => true,
    setActivity: (appId: string, activity: Record<string, unknown>) =>
      void invoke('discord_set', { appId, activity }),
    clear: () => void invoke('discord_clear'),
    addListener: (event: string, fn: (payload: { status: string }) => void) => {
      const off = listen<{ status: string }>(`discord-${event === 'onStatus' ? 'status' : event}`, (e) => fn(e.payload));
      return { remove: () => void off.then((f) => f()) };
    },
  };
}
