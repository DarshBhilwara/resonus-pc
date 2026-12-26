/** What the layout's own play buttons do: a whole album, playlist, artist or
 *  radio from its card or its line in the library. */
import { getAlbum, getArtist, getPlaylist, getPlaylists, getStarred, getTopSongs, type Song } from '@/api/data';
import { tg } from '@/i18n';
import { folderParts, songsOf as songsOfParts } from '@/lib/folderSongs';
import { folderHref } from '@/lib/playlistFolders';
import { queryClient } from '@/lib/query';
import { buildRadioDef, radioTracks, radioWanted } from '@/lib/radioBuild';
import { usePlayerStore } from '@/store/player';
import { usePlaylistFolders } from '@/store/playlistFolders';
import { useRadios } from '@/store/radios';
import { useToast } from '@/store/toast';

export type Kind = 'album' | 'playlist' | 'artist' | 'radio' | 'favorites' | 'folder';

export const hrefOf = (kind: Kind, id: string) =>
  kind === 'favorites' ? '/favorites' : kind === 'folder' ? folderHref(id) : kind === 'radio' ? `/artist-radio/${id}` : `/${kind}/${id}`;

async function songsOf(kind: Kind, id: string): Promise<{ songs: Song[]; name: string }> {
  if (kind === 'album') {
    const r = await queryClient.fetchQuery({ queryKey: ['album', id], queryFn: () => getAlbum(id) });
    return { songs: r.songs, name: r.album.name };
  }
  if (kind === 'playlist') {
    const r = await queryClient.fetchQuery({ queryKey: ['playlist', id], queryFn: () => getPlaylist(id) });
    return { songs: r.songs, name: r.playlist.name };
  }
  if (kind === 'folder') {
    const folder = usePlaylistFolders.getState().folders.find((f) => f.id === id);
    if (!folder) throw new Error('folder');
    const lists = await queryClient.fetchQuery({ queryKey: ['playlists'], queryFn: () => getPlaylists() });
    const inside = lists.filter((p) => folder.playlists.includes(p.id));
    return { songs: songsOfParts(await folderParts(inside)), name: folder.name };
  }
  if (kind === 'favorites') {
    const r = await queryClient.fetchQuery({ queryKey: ['starred'], queryFn: () => getStarred() });
    return { songs: r.songs, name: tg('Favorites') };
  }
  if (kind === 'artist') {
    const { artist, albums } = await queryClient.fetchQuery({ queryKey: ['artist', id], queryFn: () => getArtist(id) });
    let songs = await getTopSongs(artist.name).catch(() => []);
    if (!songs.length) songs = (await Promise.all(albums.slice(0, 10).map((a) => getAlbum(a.id)))).flatMap((r) => r.songs);
    return { songs, name: artist.name };
  }
  await useRadios.getState().hydrate();
  let def = useRadios.getState().defs.find((d) => d.seed.id === id) ?? null;
  if (!def) {
    const { artist } = await getArtist(id);
    def = await buildRadioDef({ id, name: artist.name, coverArt: artist.coverArt });
  }
  if (!def) throw new Error('radio');
  const songs = def.tracks?.length ? def.tracks : await radioTracks(def);
  // Kept with the radio, as its own screen does, so both show the same list.
  const { defs, setDefs } = useRadios.getState();
  if (!def.tracks?.length && defs.some((d) => d.seed.id === id)) {
    await setDefs(defs.map((d) => (d.seed.id === id ? { ...d, tracks: songs } : d)));
  }
  return { songs: radioWanted(def, songs), name: tg('{artist} Radio', { artist: def.seed.name }) };
}

/** Plays it, or pauses and resumes it when it is what is playing. */
export async function playThing(kind: Kind, id: string) {
  const p = usePlayerStore.getState();
  const href = hrefOf(kind, id);
  if (p.sourceHref === href && p.queue.length) return p.toggle();
  try {
    const { songs, name } = await songsOf(kind, id);
    if (!songs.length) throw new Error('empty');
    await p.playQueue(songs, 0, name, href);
  } catch {
    useToast.getState().show(tg("Couldn't load songs."));
  }
}
