/**
 * What was listened to, month by month, kept on this computer and per profile.
 * A listen counts when the app would report it to the server (its scrobble
 * rule), so with both scrobble rules off nothing is counted here either.
 */
import type { Song } from '@/api/subsonic';

import { isDesktop, useDesktopSettings } from './settings';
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
  if (!isDesktop || !useDesktopSettings.getState().settings.listeningStats) return;
  const key = scope() + monthOf(new Date());
  const next = addListen(
    readKey(key),
    song.id,
    { title: song.title, artist: song.artist ?? '', coverArt: song.coverArt ?? song.albumId },
    song.duration ?? 0,
  );
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Full: this listen is lost, the music goes on.
  }
}

function readKey(key: string): Month {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') as Month;
  } catch {
    return {};
  }
}

/** The months that have something, "YYYY-MM", oldest first. */
export function months(): string[] {
  const prefix = scope();
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length))
    .sort();
}

export const readMonth = (month: string): Month => readKey(scope() + month);

export function clearStats() {
  for (const m of months()) localStorage.removeItem(scope() + m);
}
