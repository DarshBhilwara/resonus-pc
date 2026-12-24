/**
 * What was listened to, month by month, kept on this device and per profile.
 * A listen counts when the app would report it to the server (its scrobble
 * rule), so with both scrobble rules off nothing is counted here either.
 */
import type { Song } from '@/api/subsonic';

import * as kv from './kv';
import { useDesktopSettings } from './settings';
import { addListen, type Month } from './statsSum';

const PREFIX = 'resonus.desktop.stats.';

/** Required on first use: the auth store imports half the app. */
function scope(): string {
  const id = (require('@/store/auth') as typeof import('@/store/auth')).profileScopeId();
  return `${PREFIX}${encodeURIComponent(id)}.`;
}

/** "2026-12", local time. */
export const monthOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function countListen(song: Song) {
  if (!useDesktopSettings.getState().settings.listeningStats) return;
  const key = scope() + monthOf(new Date());
  const next = addListen(
    readKey(key),
    song.id,
    { title: song.title, artist: song.artist ?? '', coverArt: song.coverArt ?? song.albumId },
    song.duration ?? 0,
  );
  try {
    kv.write(key, JSON.stringify(next));
  } catch {
    // Full: this listen is lost, the music goes on.
  }
}

function readKey(key: string): Month {
  try {
    return JSON.parse(kv.read(key) ?? '{}') as Month;
  } catch {
    return {};
  }
}

/** The months that have something, "YYYY-MM", oldest first. */
export function months(): string[] {
  const prefix = scope();
  return kv
    .keys(prefix)
    .map((k) => k.slice(prefix.length))
    .sort();
}

export const readMonth = (month: string): Month => readKey(scope() + month);

export function clearStats() {
  for (const m of months()) kv.remove(scope() + m);
}
