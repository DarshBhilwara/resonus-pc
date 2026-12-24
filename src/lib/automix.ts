/**
 * Automix: songs of a near tempo after each other, faded into one another.
 * shortcut: it goes by the BPM tag and does not line up the beats; matching
 * beats would take the player analysing the audio and stretching it.
 */
import type { Song } from '@/api/subsonic';

export const AUTOMIX_FADE = 8;

/** How many seconds `current` fades into `next`; 0 is no fade. */
export function fadeFor(
  settings: { crossfadeSec: number; automix: boolean },
  current: Song | undefined,
  next: Song | undefined,
): number {
  if (settings.crossfadeSec > 0 || !settings.automix) return settings.crossfadeSec;
  // An album in its own order is left as it was made: live ones run on.
  const runsOn =
    !!current?.albumId &&
    current.albumId === next?.albumId &&
    (current.discNumber ?? 1) === (next?.discNumber ?? 1) &&
    !!current.track &&
    next?.track === current.track + 1;
  return runsOn ? 0 : AUTOMIX_FADE;
}

/** How far apart two tempos are, half and double time counting as the same. */
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), Math.abs(a - b * 2), Math.abs(a * 2 - b));

/**
 * Puts the songs with a BPM tag in a chain of nearest tempos, in the places the
 * tagged songs had; the rest stay where they were.
 */
export function orderByTempo(songs: Song[]): Song[] {
  const left = songs.filter((s) => s.bpm);
  const chain = left.splice(0, 1);
  while (left.length) {
    const last = chain[chain.length - 1].bpm!;
    let best = 0;
    for (let i = 1; i < left.length; i++) if (apart(last, left[i].bpm!) < apart(last, left[best].bpm!)) best = i;
    chain.push(...left.splice(best, 1));
  }
  let at = 0;
  return songs.map((s) => (s.bpm ? chain[at++] : s));
}
