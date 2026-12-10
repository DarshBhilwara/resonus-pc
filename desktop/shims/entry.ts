// Desktop entry: runs the boot code (fetch through Rust) first, then the real
// expo-router entry. metro-desktop.js aliases 'expo-router/entry' to this file.
import './boot';
import '../runtime';
import { createAudioPlayer } from './expo-audio';
import * as legacyFs from './expo-file-system/legacy';
import 'expo-router/entry-classic';

// Lets selftest.js drive the audio shim the way the app does (RESONUS_SELFTEST).
if (typeof window !== 'undefined' && (window as { __RESONUS_SELFTEST__?: boolean }).__RESONUS_SELFTEST__) {
  const w = window as unknown as Record<string, unknown>;
  w.__resonusAudio = { createAudioPlayer };
  w.__resonusFs = legacyFs;
  // Loaded on call: the scanner's imports must not start from here (an import cycle).
  w.__resonusLocal = () => require('@/lib/localLibrary');
}
