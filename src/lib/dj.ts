/** The DJ's own play log (hour of each play, which the history does not keep) and its button. */
import { getMostPlayedSongs, getRandomSongs, getSimilarSongs, getStarred } from '@/api/data';
import type { Song } from '@/api/subsonic';
import { tg } from '@/i18n';
import { orderByTempo } from '@/lib/automix';
import { djMix, inGenre, mergeLogs, type DjEntry } from '@/lib/djMix';
import { extrasFor, isForeign, route, serverKey } from '@/lib/multiServer';
import { safeKey } from '@/lib/queue';
import { primaryUrl } from '@/lib/serverUrls';
import { others, syncNow } from '@/lib/sync';
import { getItem, setItem } from '@/lib/storage';
import { isIncognito } from '@/store/incognito';
import { useAuthStore } from '@/store/auth';
import { usePlayerStore } from '@/store/player';
import { songsToShuffle } from '@/store/ratings';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

// The web view's storage is small and shared with the rest of the app.
const MAX_SONGS = 300;
const MAX_HOURS = 12;

function key(): string {
  const { auth } = useAuthStore.getState();
  return auth ? `resonus.dj.${safeKey(primaryUrl(auth))}.${safeKey(auth.username)}` : 'resonus.dj.local';
}

async function readLog(at: string): Promise<DjEntry[]> {
  try {
    return JSON.parse((await getItem(at)) ?? '[]') as DjEntry[];
  } catch {
    return [];
  }
}

// One write after another, so two quick plays do not overwrite each other.
let writing: Promise<unknown> = Promise.resolve();

/** Rewrites one song's entry, which goes to the front. */
function update(song: Song, change: (before?: DjEntry) => DjEntry): void {
  const at = key();
  writing = writing
    .then(async () => {
      const log = await readLog(at);
      const before = log.find((e) => e.song.id === song.id);
      await setItem(at, JSON.stringify([change(before), ...log.filter((e) => e !== before)].slice(0, MAX_SONGS)));
    })
    .catch(() => {});
}

let watching = false;

/** Moving on within the first 30 seconds is a skip; past halfway takes one back. */
function watchSkips(): void {
  if (watching) return;
  watching = true;
  usePlayerStore.subscribe((s, prev) => {
    const song = prev.queue[prev.index];
    if (!song || s.queue !== prev.queue || s.index <= prev.index || isIncognito()) return;
    const skipped = prev.durationSec > 45 && prev.positionSec < 30;
    if (!skipped && !(prev.positionSec > prev.durationSec / 2)) return;
    update(song, (e) => ({
      song,
      hours: e?.hours ?? [],
      last: e?.last ?? Date.now(),
      skips: Math.max(0, (e?.skips ?? 0) + (skipped ? 1 : -1)),
    }));
  });
}

export function djRecord(song: Song, now = new Date()): void {
  // Radio and podcasts carry their own address: not music for a mix.
  if (song.url) return;
  watchSkips();
  update(song, (e) => ({
    song,
    hours: [now.getHours(), ...(e?.hours ?? [])].slice(0, MAX_HOURS),
    last: now.getTime(),
    skips: e?.skips,
  }));
}

/** Leaves this device's records with the helper and fetches the others'. */
export async function syncDevices(): Promise<boolean> {
  await writing;
  return syncNow(await readLog(key()));
}

/** A new mix every time it is called, of one genre when one is given. */
export async function playDj(genre?: string): Promise<void> {
  // A source that fails leaves the others to fill the mix.
  const or = <T>(p: Promise<T>, none: T) => p.catch(() => none);
  const [log, starred, most, random] = await Promise.all([
    readLog(key()),
    or(getStarred().then((s) => s.songs), []),
    or(getMostPlayedSongs(50), []),
    or(getRandomSongs(genre ? 100 : 60, genre), []),
  ]);
  const favourites = [...starred, ...most];
  const seeds = [...favourites].sort(() => Math.random() - 0.5).slice(0, 3);
  const similar = (await Promise.all(seeds.map((s) => or(getSimilarSongs(s.id, 10), [])))).flat();
  const fits = (s: Song) => !genre || inGenre(s, genre);
  // What was played from a server that is switched off now stays out.
  const account = useAuthStore.getState().auth;
  const on = new Set(account ? extrasFor(account).map(serverKey) : []);
  const here = (s: Song) => !account || !isForeign(s.id) || on.has(serverKey(route(account, s.id).auth));
  const songs = djMix({
    log: mergeLogs([log, ...others().map((d) => d.dj ?? [])]).filter((e) => fits(e.song) && here(e.song)),
    favourites: favourites.filter(fits),
    fresh: [...similar, ...random].filter(fits),
  });
  const chosen = songsToShuffle(songs);
  const wanted = useSettings.getState().automix ? orderByTempo(chosen) : chosen;
  if (wanted.length === 0) {
    useToast.getState().show(tg("Couldn't load songs."));
    return;
  }
  await usePlayerStore.getState().playQueue(wanted, 0, genre ? `${tg('DJ')}: ${genre}` : tg('DJ'));
}
