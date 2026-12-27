/**
 * Dispatch by server type. Exposes the same surface as `subsonic.ts`
 * but chooses the implementation based on the active profile: Jellyfin has its
 * own API (`jellyfin.ts`); Navidrome, OpenSubsonic, and Ampache speak Subsonic.
 *
 * Stores and screens that need to pass explicit `auth` import from
 * here (others use `data.ts`, which also handles offline mode).
 */
import { tg } from '@/i18n';
import { byArtistSortName } from '@/lib/librarySort';
import { type Guest, readComment, removeAt, weaveIn, writeComment } from '@/lib/mixedPlaylist';
import { ask, askAll, extrasFor, fromWire, isForeign, join, marked, pageOfAll, route, serverKey, songById, toWire, useExtraServer, weave } from '@/lib/multiServer';
import * as Jellyfin from './jellyfin';
import * as Navidrome from './navidrome';
import * as Subsonic from './subsonic';
import { SubsonicRequestError } from './subsonic';
import {
  type AlbumListType,
  type SongListSort,
  type SortDirection,
  type StarType,
  type SubsonicAuth,
} from './subsonic';

export { COVER, normalizeUrl, SubsonicRequestError } from './subsonic';
export type {
  Album,
  AlbumListType,
  Artist,
  ArtistInfo,
  FolderContents,
  FolderEntry,
  Genre,
  GuestAlbum,
  LyricLine,
  MusicFolder,
  PlaybackState,
  Playlist,
  RadioStation,
  SavedQueue,
  ScanStatus,
  SearchResult,
  Song,
  SongListSort, SongLyrics, SortDirection, Starred, StarType, SubsonicAuth
} from './subsonic';

// What counts as the same thing on both servers, so it is listed once.
const low = (s?: string) => (s ?? '').trim().toLowerCase();
// With duplicates wanted, every id stands for itself.
const once = () => useExtraServer.getState().prefs.dedupe;
export const sameSong = (s: Subsonic.Song) => (once() ? `${low(s.artist)}|${low(s.album)}|${low(s.title)}` : s.id);
const sameAlbum = (a: Subsonic.Album) => (once() ? `${low(a.artist)}|${low(a.name)}` : a.id);
const sameArtist = (a: { name?: string }) => low(a.name);

type Dated = Subsonic.Album & { created?: string; played?: string; starred?: string; playCount?: number };
const latest = (field: 'created' | 'played' | 'starred') => (a: Dated, b: Dated) =>
  (b[field] ?? '').localeCompare(a[field] ?? '');
const byName = (a: Dated, b: Dated) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** How two servers' album lists are put into one; the rest take turns. */
const ALBUM_ORDER: Partial<Record<AlbumListType, (a: Dated, b: Dated) => number>> = {
  newest: latest('created'),
  recent: latest('played'),
  starred: latest('starred'),
  frequent: (a, b) => (b.playCount ?? 0) - (a.playCount ?? 0),
  highest: (a, b) => (b.userRating ?? 0) - (a.userRating ?? 0),
  alphabeticalByName: byName,
  alphabeticalByArtist: (a, b) =>
    (a.artist ?? '').localeCompare(b.artist ?? '', undefined, { sensitivity: 'base' }) || byName(a, b),
  byYear: (a, b) => (b.year ?? 0) - (a.year ?? 0),
};

/** Implementation matching the profile (same signature in both). */
function api(auth: SubsonicAuth) {
  return auth.serverType === 'jellyfin' ? Jellyfin : Subsonic;
}

export function makeAuth(
  serverUrl: string,
  username: string,
  password: string,
  serverType?: string,
  plainAuth?: boolean,
  apiKey?: boolean,
  /** Jellyfin: sign in as this device again rather than as a new one. */
  deviceId?: string,
): Promise<SubsonicAuth> {
  if (apiKey) return Subsonic.makeApiKeyAuth(serverUrl, password, serverType);
  if (serverType === 'jellyfin') return Jellyfin.makeAuth(serverUrl, username, password, deviceId);
  return Subsonic.makeAuth(serverUrl, username, password, serverType, plainAuth);
}

export const ping = (auth: SubsonicAuth) => api(auth).ping(auth);

/**
 * Does the server at `serverUrl` respond with these credentials? Short probe
 * (to choose among several candidate URLs when switching networks). The internal
 * `ping` aborts after 15 s; here we cut earlier with a race against the
 * timeout to avoid waiting too long for an unreachable URL.
 */
export async function reachable(
  auth: SubsonicAuth,
  serverUrl: string,
  timeoutMs = 4000,
): Promise<boolean> {
  const candidate: SubsonicAuth = { ...auth, serverUrl };
  try {
    await Promise.race([
      ping(candidate),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), timeoutMs),
      ),
    ]);
    return true;
  } catch {
    return false;
  }
}

export const getMusicFolders = (auth: SubsonicAuth) => api(auth).getMusicFolders(auth);

// Folder navigation: Subsonic protocol only (Jellyfin doesn't use it; the UI
// hides the section for that backend), so it delegates directly to Subsonic.
export const getIndexes = (auth: SubsonicAuth, musicFolderId?: string) =>
  Subsonic.getIndexes(auth, musicFolderId);

export const getMusicDirectory = (auth: SubsonicAuth, id: string) =>
  Subsonic.getMusicDirectory(auth, id);

export const getAlbumList = (
  auth: SubsonicAuth,
  type: AlbumListType = 'newest',
  size?: number,
  offset?: number,
  musicFolderId?: string,
): Promise<Subsonic.Album[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getAlbumList(auth, type, size, offset, musicFolderId);
  // A random page has no offset to speak of: a handful from each, mixed.
  return pageOfAll(
    auth,
    extras,
    size ?? 20,
    type === 'random' ? 0 : (offset ?? 0),
    (a, s, o) => api(a).getAlbumList(a, type, s, o),
    sameAlbum,
    ALBUM_ORDER[type],
  );
};

/** The albums your own server got last, without the others. */
export const newFromMine = (auth: SubsonicAuth): Promise<Subsonic.Album[]> => api(auth).getAlbumList(auth, 'newest', 20);

/** The albums the other servers got last, newest first. */
export const newFromOthers = async (auth: SubsonicAuth): Promise<Subsonic.Album[]> => {
  const lists = await askAll(extrasFor(auth), [] as Subsonic.Album[], (a) => api(a).getAlbumList(a, 'newest', 20));
  return (lists.flat() as Dated[]).sort(latest('created')).slice(0, 20);
};

export const getGenres = async (auth: SubsonicAuth): Promise<Subsonic.Genre[]> => {
  const extras = extrasFor(auth);
  if (extras.length === 0) return api(auth).getGenres(auth);
  const [mine, others] = await Promise.all([
    api(auth).getGenres(auth),
    askAll(extras, [], (a) => api(a).getGenres(a)),
  ]);
  const byName = new Map(mine.map((g) => [g.value, { ...g }]));
  for (const g of others.flat()) {
    const have = byName.get(g.value);
    if (!have) byName.set(g.value, g);
    else {
      have.songCount = (have.songCount ?? 0) + (g.songCount ?? 0);
      have.albumCount = (have.albumCount ?? 0) + (g.albumCount ?? 0);
    }
  }
  return [...byName.values()];
};

export const getAlbumsByGenre = (
  auth: SubsonicAuth,
  genre: string,
  size?: number,
  offset?: number,
  musicFolderId?: string,
  // Jellyfin's alone, like the songs below: `getAlbumList2` takes one of its
  // own fixed types OR a genre, never both.
  sort?: AlbumListType,
  dir?: SortDirection,
): Promise<Subsonic.Album[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getAlbumsByGenre(auth, genre, size, offset, musicFolderId, sort, dir);
  return pageOfAll(auth, extras, size ?? 20, offset ?? 0, (a, s, o) => api(a).getAlbumsByGenre(a, genre, s, o, undefined, sort, dir), sameAlbum);
};

export const getSongList = (
  auth: SubsonicAuth,
  sort?: SongListSort,
  count?: number,
  offset?: number,
  musicFolderId?: string,
): Promise<Subsonic.Song[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getSongList(auth, sort, count, offset, musicFolderId);
  return pageOfAll(auth, extras, count ?? 50, offset ?? 0, (a, s, o) => api(a).getSongList(a, sort, s, o), sameSong);
};

export const searchSongs = async (
  auth: SubsonicAuth,
  query: string,
  count?: number,
  musicFolderId?: string,
): Promise<Subsonic.Song[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).searchSongs(auth, query, count, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).searchSongs(auth, query, count),
    askAll(extras, [], (a) => api(a).searchSongs(a, query, count)),
  ]);
  return weave(mine, others, sameSong);
};

export const getSongsByGenre = (
  auth: SubsonicAuth,
  genre: string,
  count?: number,
  offset?: number,
  musicFolderId?: string,
  // Only Jellyfin reads it: `getSongsByGenre` is a Subsonic endpoint that takes
  // no order, which is the whole reason the genre screen asks the data layer
  // what each server can do before it offers a menu (see `genreSongSorts`).
  sort?: SongListSort,
  dir?: SortDirection,
): Promise<Subsonic.Song[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getSongsByGenre(auth, genre, count, offset, musicFolderId, sort, dir);
  return pageOfAll(auth, extras, count ?? 50, offset ?? 0, (a, s, o) => api(a).getSongsByGenre(a, genre, s, o, undefined, sort, dir), sameSong);
};

export const getAlbum = async (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return marked(await api(r.auth).getAlbum(r.auth, r.id), r.mark);
};

export const getArtists = async (auth: SubsonicAuth, musicFolderId?: string): Promise<Subsonic.Artist[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getArtists(auth, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).getArtists(auth),
    askAll(extras, [], (a) => api(a).getArtists(a)),
  ]);
  return join(mine, others, sameArtist).sort(byArtistSortName);
};

export const getArtist = async (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  const found = marked(await api(r.auth).getArtist(r.auth, r.id), r.mark);
  const extras = r.mark ? [] : extrasFor(auth);
  if (extras.length === 0) return found;
  // An artist both have is listed once, under yours, with the albums of both.
  const others = await askAll(extras, [], async (a) => {
    const match = (await api(a).search(a, found.artist.name)).artists.find(
      (x) => sameArtist(x) === sameArtist(found.artist),
    );
    return match ? (await api(a).getArtist(a, match.id)).albums : [];
  });
  return { ...found, albums: join(found.albums, others, sameAlbum) };
};

export const getArtistInfo = async (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return marked(await api(r.auth).getArtistInfo(r.auth, r.id), r.mark);
};

export const getPublicAlbumArt = (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return api(r.auth).getPublicAlbumArt(r.auth, r.id);
};

export const getAppearsOn = async (
  auth: SubsonicAuth,
  artistId: string,
  artistName: string,
  musicFolderId?: string,
) => {
  const r = route(auth, artistId);
  return marked(await api(r.auth).getAppearsOn(r.auth, r.id, artistName, musicFolderId), r.mark);
};

export const getTopSongs = async (
  auth: SubsonicAuth,
  artist: string,
  count?: number,
  artistId?: string,
) => {
  const r = route(auth, artistId ?? '');
  return marked(await api(r.auth).getTopSongs(r.auth, artist, count, r.id || undefined), r.mark);
};

export const getSimilarSongs = async (auth: SubsonicAuth, id: string, count?: number) => {
  const r = route(auth, id);
  return marked(await api(r.auth).getSimilarSongs(r.auth, r.id, count), r.mark);
};

export const getMostPlayedSongs = async (
  auth: SubsonicAuth,
  size?: number,
  musicFolderId?: string,
): Promise<Subsonic.Song[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getMostPlayedSongs(auth, size, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).getMostPlayedSongs(auth, size),
    askAll(extras, [], (a) => api(a).getMostPlayedSongs(a, size)),
  ]);
  return weave(mine, others, sameSong).slice(0, size ?? 50);
};

export const getRandomSongs = async (
  auth: SubsonicAuth,
  size?: number,
  genre?: string,
  musicFolderId?: string,
): Promise<Subsonic.Song[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getRandomSongs(auth, size, genre, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).getRandomSongs(auth, size, genre),
    askAll(extras, [], (a) => api(a).getRandomSongs(a, size, genre)),
  ]);
  return weave(mine, others, sameSong).slice(0, size ?? 200);
};

export const search = async (
  auth: SubsonicAuth,
  query: string,
  musicFolderId?: string,
  /** One library: 'mine' or another server's key. All of them without it. */
  only?: string,
): Promise<Subsonic.SearchResult> => {
  if (only && only !== 'mine') {
    const [theirs] = await askAll(
      extrasFor(auth).filter((a) => serverKey(a) === only),
      { artists: [], albums: [], songs: [] },
      (a) => api(a).search(a, query),
    );
    return theirs ?? { artists: [], albums: [], songs: [] };
  }
  const extras = musicFolderId || only ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).search(auth, query, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).search(auth, query),
    askAll(extras, { artists: [], albums: [], songs: [] }, (a) => api(a).search(a, query)),
  ]);
  return {
    artists: weave(mine.artists, others.map((o) => o.artists), sameArtist),
    albums: weave(mine.albums, others.map((o) => o.albums), sameAlbum),
    songs: weave(mine.songs, others.map((o) => o.songs), sameSong),
  };
};

export const searchAlbums = async (
  auth: SubsonicAuth,
  query: string,
  count?: number,
  musicFolderId?: string,
): Promise<Subsonic.Album[]> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).searchAlbums(auth, query, count, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).searchAlbums(auth, query, count),
    askAll(extras, [], (a) => api(a).searchAlbums(a, query, count)),
  ]);
  return weave(mine, others, sameAlbum);
};

export const getStarred = async (auth: SubsonicAuth, musicFolderId?: string): Promise<Subsonic.Starred> => {
  const extras = musicFolderId ? [] : extrasFor(auth);
  if (extras.length === 0) return api(auth).getStarred(auth, musicFolderId);
  const [mine, others] = await Promise.all([
    api(auth).getStarred(auth),
    askAll(extras, { songs: [], albums: [], artists: [] }, (a) => api(a).getStarred(a)),
  ]);
  return {
    songs: weave(mine.songs, others.map((o) => o.songs), sameSong),
    albums: weave(mine.albums, others.map((o) => o.albums), sameAlbum),
    artists: weave(mine.artists, others.map((o) => o.artists), sameArtist),
  };
};

export const star = (auth: SubsonicAuth, id: string, type?: StarType) => {
  const r = route(auth, id);
  return api(r.auth).star(r.auth, r.id, type);
};

export const unstar = (auth: SubsonicAuth, id: string, type?: StarType) => {
  const r = route(auth, id);
  return api(r.auth).unstar(r.auth, r.id, type);
};

export const setRating = (auth: SubsonicAuth, id: string, rating: number) => {
  const r = route(auth, id);
  return api(r.auth).setRating(r.auth, r.id, rating);
};

export const getPlaylists = async (auth: SubsonicAuth): Promise<Subsonic.Playlist[]> => {
  const extras = extrasFor(auth);
  // The note about the other server's songs is not part of the description,
  // and they count.
  const tidy = (p: Subsonic.Playlist) => {
    const { text, guests } = readComment(p.comment);
    return guests.length === 0 ? p : { ...p, comment: text, songCount: (p.songCount ?? 0) + guests.length };
  };
  if (extras.length === 0) return (await api(auth).getPlaylists(auth)).map(tidy);
  const [mine, others] = await Promise.all([
    api(auth).getPlaylists(auth),
    askAll(extras, [], (a) => api(a).getPlaylists(a)),
  ]);
  // Their Jam rooms are playlists too, and no business of this list.
  return [...mine, ...others.flat().filter((p) => !p.name.startsWith('__resonus'))].map(tidy);
};

/** The songs of the other server noted on a playlist, those that can be had. */
async function guestSongs(home: SubsonicAuth, guests: Guest[]): Promise<{ at: number; song: Subsonic.Song }[]> {
  const out: { at: number; song: Subsonic.Song }[] = [];
  for (let i = 0; i < guests.length; i += 6) {
    const got = await Promise.all(
      guests.slice(i, i + 6).map(async ([at, id]) => {
        const song = await songById(home, fromWire(home, id)).catch(() => null);
        return song && { at, song };
      }),
    );
    out.push(...got.filter((g) => g !== null));
  }
  return out;
}

export const getPlaylist = async (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  const res = await api(r.auth).getPlaylist(r.auth, r.id);
  const { text, guests } = readComment(res.playlist.comment);
  const found = marked(res, r.mark);
  if (guests.length === 0) return found;
  const songs = weaveIn(found.songs, await guestSongs(r.auth, guests));
  return { playlist: { ...found.playlist, comment: text, songCount: songs.length }, songs };
};

export const addToPlaylist = async (auth: SubsonicAuth, playlistId: string, songIds: string[]) => {
  const r = route(auth, playlistId);
  const songs = songIds.map((id) => ({ id, to: route(auth, id) }));
  const own = songs.filter((s) => s.to.mark === r.mark).map((s) => s.to.id);
  if (own.length === songs.length) return api(r.auth).addToPlaylist(r.auth, r.id, own);
  // Another server's songs: noted on the playlist, each at its place in the list.
  if (r.auth.serverType === 'jellyfin') {
    throw new SubsonicRequestError(tg('A Jellyfin playlist can only hold its own songs'), false);
  }
  const before = await Subsonic.getPlaylist(r.auth, r.id);
  const { text, guests } = readComment(before.playlist.comment);
  const total = before.songs.length + guests.length;
  songs.forEach((s, i) => {
    if (s.to.mark !== r.mark) guests.push([total + i, toWire(r.auth, s.id)]);
  });
  if (own.length > 0) await api(r.auth).addToPlaylist(r.auth, r.id, own);
  return Subsonic.writePlaylistComment(r.auth, r.id, writeComment(text, guests));
};

export const createPlaylist = (auth: SubsonicAuth, name: string) =>
  api(auth).createPlaylist(auth, name);

export const deletePlaylist = (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return api(r.auth).deletePlaylist(r.auth, r.id);
};

export const updatePlaylist = async (
  auth: SubsonicAuth,
  id: string,
  changes: { name?: string; comment?: string; public?: boolean },
) => {
  const r = route(auth, id);
  if (changes.comment === undefined || r.auth.serverType === 'jellyfin') {
    return api(r.auth).updatePlaylist(r.auth, r.id, changes);
  }
  const { guests } = readComment((await Subsonic.getPlaylist(r.auth, r.id)).playlist.comment);
  if (guests.length === 0) return api(r.auth).updatePlaylist(r.auth, r.id, changes);
  const { comment, ...rest } = changes;
  if (Object.keys(rest).length > 0) await api(r.auth).updatePlaylist(r.auth, r.id, rest);
  return Subsonic.writePlaylistComment(r.auth, r.id, writeComment(comment, guests));
};

export const removeFromPlaylist = async (auth: SubsonicAuth, id: string, index: number) => {
  const r = route(auth, id);
  if (r.auth.serverType === 'jellyfin') return api(r.auth).removeFromPlaylist(r.auth, r.id, index);
  const { playlist, songs } = await Subsonic.getPlaylist(r.auth, r.id);
  const { text, guests } = readComment(playlist.comment);
  if (guests.length === 0) return api(r.auth).removeFromPlaylist(r.auth, r.id, index);
  const next = removeAt(guests, index, songs.length);
  if (next.own !== null) await api(r.auth).removeFromPlaylist(r.auth, r.id, next.own);
  await Subsonic.writePlaylistComment(r.auth, r.id, writeComment(text, next.guests));
};

export const reorderPlaylist = async (auth: SubsonicAuth, id: string, songIds: string[]) => {
  const r = route(auth, id);
  const songs = songIds.map((s) => ({ id: s, at: route(auth, s) }));
  const own = songs.filter((s) => s.at.mark === r.mark).map((s) => s.at.id);
  if (r.auth.serverType === 'jellyfin') return api(r.auth).reorderPlaylist(r.auth, r.id, own);
  const { playlist, songs: stored } = await Subsonic.getPlaylist(r.auth, r.id);
  const { text, guests } = readComment(playlist.comment);
  const next = songs.flatMap((s, i): Guest[] => (s.at.mark === r.mark ? [] : [[i, toWire(r.auth, s.id)]]));
  // A song whose server does not answer is not on screen, so its absence from
  // the new order does not mean it was taken out: it stays, at the end.
  for (const [, wire] of guests) {
    const here = fromWire(r.auth, wire);
    if (songIds.includes(here)) continue;
    if (!(await songById(r.auth, here).catch(() => null))) next.push([songIds.length + next.length, wire]);
  }
  if (own.length === 0) {
    // A rewrite naming no song changes nothing on Navidrome, so they go one by one.
    for (let i = stored.length - 1; i >= 0; i--) await api(r.auth).removeFromPlaylist(r.auth, r.id, i);
  } else {
    await api(r.auth).reorderPlaylist(r.auth, r.id, own);
  }
  if (guests.length > 0 || next.length > 0) {
    await Subsonic.writePlaylistComment(r.auth, r.id, writeComment(text, next));
  }
};

export const getScanStatus = (auth: SubsonicAuth) => api(auth).getScanStatus(auth);

export const startScan = (auth: SubsonicAuth) => api(auth).startScan(auth);

export const getLyrics = (auth: SubsonicAuth, artist: string, title: string) =>
  api(auth).getLyrics(auth, artist, title);

export const getLyricsBySongId = (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return api(r.auth).getLyricsBySongId(r.auth, r.id);
};

/** The server's copy of the queue holds only its own songs. */
export const savePlayQueue = async (
  auth: SubsonicAuth,
  ids: string[],
  currentId: string,
  positionMs: number,
) => {
  if (isForeign(currentId)) return;
  await api(auth).savePlayQueue(auth, ids.filter((i) => !isForeign(i)), currentId, positionMs);
};

export const getPlayQueue = (auth: SubsonicAuth) => api(auth).getPlayQueue(auth);

/** Subsonic only: Jellyfin keeps its sessions behind an API of its own. */
export const getNowPlaying = async (auth: SubsonicAuth): Promise<Subsonic.NowPlayingEntry[]> =>
  auth.serverType === 'jellyfin' ? [] : Subsonic.getNowPlaying(auth);

export const scrobble = (auth: SubsonicAuth, id: string, submission?: boolean) => {
  const r = route(auth, id);
  return api(r.auth).scrobble(r.auth, r.id, submission);
};

export const submitPlay = (auth: SubsonicAuth, id: string, at: number) => {
  const r = route(auth, id);
  return api(r.auth).submitPlay(r.auth, r.id, at);
};

/**
 * Does the server take playback state (paused, stopped), or only "now playing"?
 * Jellyfin reports session state too (`/Sessions/Playing*`), but the client
 * intentionally keeps stop out of it so played counts stay on threshold scrobbles.
 */
export const supportsPlaybackReport = async (auth: SubsonicAuth): Promise<boolean> =>
  auth.serverType === 'jellyfin' ||
  (await Subsonic.getOpenSubsonicExtensions(auth)).includes('playbackReport');

export const reportPlayback = (
  auth: SubsonicAuth,
  id: string,
  state: Subsonic.PlaybackState,
  positionSec: number,
) => {
  const r = route(auth, id);
  return r.auth.serverType === 'jellyfin'
    ? Jellyfin.reportPlayback(r.auth, r.id, state, positionSec)
    : Subsonic.reportPlayback(r.auth, r.id, state, positionSec);
};

export const getRadioStations = (auth: SubsonicAuth) => api(auth).getRadioStations(auth);

/**
 * A station's stream, at the moment of playing it: its own address where it
 * has one (every Subsonic station, most Jellyfin ones), else whatever
 * Jellyfin opens for that channel.
 */
export const radioStreamUrl = async (
  auth: SubsonicAuth,
  station: Subsonic.RadioStation,
): Promise<string | null> =>
  station.streamUrl ||
  (auth.serverType === 'jellyfin' ? Jellyfin.resolveRadioStream(auth, station.id) : null);

export const createRadioStation = (
  auth: SubsonicAuth,
  name: string,
  streamUrl: string,
  homePageUrl?: string,
) => api(auth).createRadioStation(auth, name, streamUrl, homePageUrl);

export const updateRadioStation = (
  auth: SubsonicAuth,
  id: string,
  name: string,
  streamUrl: string,
  homePageUrl?: string,
) => api(auth).updateRadioStation(auth, id, name, streamUrl, homePageUrl);

export const deleteRadioStation = (auth: SubsonicAuth, id: string) =>
  api(auth).deleteRadioStation(auth, id);

export const coverArtUrl = (auth: SubsonicAuth, id: string | undefined, size?: number) => {
  const r = route(auth, id ?? '');
  return api(r.auth).coverArtUrl(r.auth, r.id || undefined, size);
};

export const downloadUrl = (auth: SubsonicAuth, id: string) => {
  const r = route(auth, id);
  return api(r.auth).downloadUrl(r.auth, r.id);
};

export const streamUrl = (
  auth: SubsonicAuth,
  id: string,
  maxBitRate?: number,
  timeOffset?: number,
  format?: string,
) => {
  const r = route(auth, id);
  return api(r.auth).streamUrl(r.auth, r.id, maxBitRate, timeOffset, format);
};

/** Server OpenSubsonic extensions (Jellyfin doesn't have them: empty list). */
export const getOpenSubsonicExtensions = (auth: SubsonicAuth): Promise<string[]> =>
  auth.serverType === 'jellyfin'
    ? Promise.resolve([])
    : Subsonic.getOpenSubsonicExtensions(auth);

/**
 * Can the server start a stream partway into the track? That is what moving
 * around inside a transcode comes down to, since the stream is being made as it
 * is sent. Subsonic servers announce it as an OpenSubsonic extension and most
 * don't have it; Jellyfin's streaming endpoint takes the offset itself, so
 * there is nothing to ask it.
 */
export const supportsTranscodeOffset = async (auth: SubsonicAuth): Promise<boolean> =>
  auth.serverType === 'jellyfin' ||
  (await Subsonic.getOpenSubsonicExtensions(auth)).includes('transcodeOffset');

/**
 * Gives the signed-in user a new password on the server itself (#380). Only
 * their own: no server lets one user change another's this way, and an admin
 * changing someone else's does it in the server's own pages.
 *
 * The current password is asked for and checked whatever the server: Navidrome
 * and Jellyfin check it themselves, and Subsonic's `changePassword` does not,
 * so it is compared with what the profile holds. The errors carry words fit to
 * show; nothing on this phone changes here (`useAuthStore.changePassword`
 * saves the new one once this succeeds).
 */
export async function changeServerPassword(auth: SubsonicAuth, current: string, next: string): Promise<void> {
  if (auth.serverType === 'jellyfin') return Jellyfin.changePassword(auth, current, next);
  if (auth.serverType === 'navidrome') {
    // Navidrome's Subsonic API answers 501 to `changePassword`: its own API is
    // the way, and it asks for the current password itself.
    try {
      await Navidrome.updateOwnAccount(auth, current, { password: next });
    } catch (e) {
      throw accountError(e);
    }
    return;
  }
  if ((await Subsonic.matchesSaved(auth, current)) === false) {
    throw new SubsonicRequestError(tg('The current password is not right'), false);
  }
  await Subsonic.changePassword(auth, next);
}

/** A Navidrome account error, in words a person can act on. */
export function accountError(e: unknown): Error {
  const kind = (e as { kind?: string } | null)?.kind;
  if (kind === 'auth') return new Error(tg('The current password is not right'));
  if (kind === 'forbidden') return new Error(tg("Your server doesn't let accounts be changed from apps"));
  return e instanceof Error ? e : new Error(String(e));
}
