/**
 * Blend: one mix from your taste and your friend's. Each listener's app keeps a
 * public playlist of their own favourites on their own server, and reads the
 * others'. Nothing is ever written on somebody else's server.
 */
import * as Subsonic from '@/api/subsonic';
import type { Song, SubsonicAuth } from '@/api/subsonic';
import { tg } from '@/i18n';
import { orderByTempo } from '@/lib/automix';
import { blendMix } from '@/lib/blendMix';
import { ask, extrasFor, isForeign, route } from '@/lib/multiServer';
import { safeKey } from '@/lib/queue';
import { primaryUrl } from '@/lib/serverUrls';
import { getItem, setItem } from '@/lib/storage';
import { useAuthStore } from '@/store/auth';
import { usePlayerStore } from '@/store/player';
import { songsToShuffle } from '@/store/ratings';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const DAY = 24 * 60 * 60 * 1000;

async function myTaste(auth: SubsonicAuth): Promise<Song[]> {
  const [starred, most] = await Promise.all([
    Subsonic.getStarred(auth).then((s) => s.songs),
    Subsonic.getMostPlayedSongs(auth, 50),
  ]);
  const seen = new Map([...starred, ...most].filter((s) => !isForeign(s.id)).map((s) => [s.id, s]));
  return [...seen.values()].slice(0, 100);
}

const mine = async (auth: SubsonicAuth) =>
  (await Subsonic.getBlendLists(auth)).find((p) => !p.owner || p.owner === auth.username);

/** Writes this listener's favourites where the others can read them, once a day at most. */
export async function shareTaste(): Promise<void> {
  const { auth } = useAuthStore.getState();
  if (!auth || auth.serverType === 'jellyfin') return;
  const key = `resonus.blend.${safeKey(primaryUrl(auth))}.${safeKey(auth.username)}`;
  if (Date.now() - Number((await getItem(key)) ?? 0) < DAY) return;
  const songs = await myTaste(auth);
  if (!songs.length) return;
  let id = (await mine(auth))?.id;
  if (!id) {
    await Subsonic.createPlaylist(auth, Subsonic.BLEND_LIST).catch(() => {});
    id = (await mine(auth))?.id;
  }
  if (!id) return;
  await Subsonic.reorderPlaylist(auth, id, songs.map((s) => s.id));
  await Subsonic.updatePlaylist(auth, id, { public: true });
  await setItem(key, String(Date.now()));
}

/** The favourites other listeners shared, on your server and on your friend's. */
async function theirTastes(auth: SubsonicAuth): Promise<Song[][]> {
  const here = (await Subsonic.getBlendLists(auth))
    .filter((p) => p.owner && p.owner !== auth.username)
    .map((p) => Subsonic.getPlaylist(auth, p.id).then((r) => r.songs));
  const there = extrasFor(auth).map(async (extra) => {
    const lists = await ask(extra, [], Subsonic.getBlendLists);
    const songs = await Promise.all(
      lists
        .filter((p) => p.owner && p.owner !== extra.username)
        .map((p) => ask(extra, [], (a) => Subsonic.getPlaylist(a, route(auth, p.id).id).then((r) => r.songs))),
    );
    return songs.flat();
  });
  return (await Promise.all([...here, ...there])).filter((t) => t.length > 0);
}

export async function playBlend(): Promise<void> {
  const { auth } = useAuthStore.getState();
  if (!auth) return;
  const toast = useToast.getState().show;
  try {
    await shareTaste().catch(() => {});
    const theirs = await theirTastes(auth);
    if (!theirs.length) {
      toast(tg('Your friend needs to switch Blend on too.'));
      return;
    }
    const mix = songsToShuffle(blendMix([await myTaste(auth), ...theirs]));
    const songs = useSettings.getState().automix ? orderByTempo(mix) : mix;
    await usePlayerStore.getState().playQueue(songs, 0, tg('Blend'));
  } catch {
    toast(tg("Couldn't load songs."));
  }
}
