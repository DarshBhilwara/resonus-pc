/** The DJ's own play log (hour of each play, which the history does not keep) and its button. */
import { getMostPlayedSongs, getRandomSongs, getSimilarSongs, getStarred } from '@/api/data';
import type { Song } from '@/api/subsonic';
import { tg } from '@/i18n';
import { djMix, type DjEntry } from '@/lib/djMix';
import { safeKey } from '@/lib/queue';
import { primaryUrl } from '@/lib/serverUrls';
import { getItem, setItem } from '@/lib/storage';
import { useAuthStore } from '@/store/auth';
import { usePlayerStore } from '@/store/player';
import { songsToShuffle } from '@/store/ratings';
import { useToast } from '@/store/toast';

const MAX_SONGS = 500;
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

export function djRecord(song: Song, now = new Date()): void {
  const at = key();
  writing = writing
    .then(async () => {
      const log = await readLog(at);
      const before = log.find((e) => e.song.id === song.id);
      const entry = { song, hours: [now.getHours(), ...(before?.hours ?? [])].slice(0, MAX_HOURS), last: now.getTime() };
      await setItem(at, JSON.stringify([entry, ...log.filter((e) => e !== before)].slice(0, MAX_SONGS)));
    })
    .catch(() => {});
}

/** A new mix every time it is called. */
export async function playDj(): Promise<void> {
  // A source that fails leaves the others to fill the mix.
  const or = <T>(p: Promise<T>, none: T) => p.catch(() => none);
  const [log, starred, most, random] = await Promise.all([
    readLog(key()),
    or(getStarred().then((s) => s.songs), []),
    or(getMostPlayedSongs(50), []),
    or(getRandomSongs(60), []),
  ]);
  const favourites = [...starred, ...most];
  const seeds = [...favourites].sort(() => Math.random() - 0.5).slice(0, 3);
  const similar = (await Promise.all(seeds.map((s) => or(getSimilarSongs(s.id, 10), [])))).flat();
  const songs = djMix({ log, favourites, fresh: [...similar, ...random] });
  const wanted = songsToShuffle(songs);
  if (wanted.length === 0) {
    useToast.getState().show(tg("Couldn't load songs."));
    return;
  }
  await usePlayerStore.getState().playQueue(wanted, 0, tg('DJ'));
}
