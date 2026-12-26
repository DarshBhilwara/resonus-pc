/** Your library, down the left: playlists, albums, artists, radios, podcasts. */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';

import { addToPlaylist, COVER, coverArtUrl, createPlaylist, getPlaylists, getStarred, type Album, type Artist, type Playlist } from '@/api/data';
import { listChannels, podcastCover } from '@/api/podcasts';
import { openArtistMenu } from '@/components/ArtistMenuSheet';
import { Cover } from '@/components/Cover';
import { FavoritesArt } from '@/components/FavoritesArt';
import { FolderArt } from '@/components/FolderArt';
import Icon from '@/components/Icon';
import { playlistsLabel, songsLabel, useT } from '@/i18n';
import { matches } from '@/lib/librarySort';
import { filed, folderPlayed } from '@/lib/playlistFolders';
import { playRadio } from '@/lib/playRadio';
import { loadStations } from '@/lib/stations';
import { useAuthStore } from '@/store/auth';
import { usePlaying } from '@/store/jam';
import { useLastPlayed } from '@/store/lastPlayed';
import { useMediaMenu } from '@/store/mediaMenu';
import { usePins } from '@/store/pins';
import { currentSong, usePlayerStore } from '@/store/player';
import { useFolderSheet, usePlaylistFolders } from '@/store/playlistFolders';
import { useRadios } from '@/store/radios';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';
import { colors } from '@/theme';

import { useDrag } from '../runtime/DragToPlaylist';
import { hrefOf, playThing, type Kind } from './actions';
import { goTab } from './TopBar';

type Chip = 'playlists' | 'albums' | 'artists' | 'radios' | 'podcasts';
const CHIPS: [Chip, string][] = [
  ['playlists', 'Playlists'], ['albums', 'Albums'], ['artists', 'Artists'], ['radios', 'Radios'], ['podcasts', 'Podcasts'],
];

type Entry = {
  key: string;
  chip: Chip;
  name: string;
  sub: string;
  href: string;
  /** What a double click plays; stations and podcasts have their own way. */
  kind?: Kind;
  id: string;
  art: ReactNode;
  round?: boolean;
  /** When it was last heard, or made: the order of Recents. */
  at: number;
  pin?: number;
  menu?: () => void;
  open?: () => void;
  playlist?: Playlist;
  /** In a folder: listed by itself only when searching. */
  filed?: boolean;
};

const time = (s?: string) => (s ? Date.parse(s) || 0 : 0);

function useEntries(size: number): Entry[] {
  const t = useT();
  const lang = useSettings((s) => s.language);
  const auth = useAuthStore((s) => s.auth);
  const offline = useAuthStore((s) => s.offline);
  const can = !!auth || offline;
  const { data: playlists } = useQuery({ queryKey: ['playlists'], queryFn: () => getPlaylists(), enabled: can });
  const { data: starred } = useQuery({ queryKey: ['starred'], queryFn: () => getStarred(), enabled: can });
  const { data: stations } = useQuery({ queryKey: ['radioStations'], queryFn: loadStations, enabled: !!auth });
  const { data: podcasts } = useQuery({ queryKey: ['podcastChannels'], queryFn: listChannels });
  const radios = useRadios((s) => s.defs);
  const folders = usePlaylistFolders((s) => s.folders);
  const times = useLastPlayed((s) => s.times);
  const pins = usePins((s) => s.pins);
  const openMenu = useMediaMenu((s) => s.open);

  return useMemo(() => {
    const cover = (uri: string | undefined, round?: boolean, station?: string) => <Cover uri={uri} size={size} rounded={round} station={station} />;
    const out: Entry[] = [];
    const add = (e: Omit<Entry, 'key' | 'at'> & { made?: number }) =>
      out.push({ ...e, key: `${e.chip}:${e.id}`, at: Math.max(times[e.href] ?? 0, e.made ?? 0) });
    const inFolder = filed(folders);
    folders.forEach((f) => {
      const inside = (playlists ?? []).filter((p) => f.playlists.includes(p.id));
      add({
        chip: 'playlists', kind: 'folder', id: f.id, name: f.name, href: hrefOf('folder', f.id),
        sub: [t('Folder'), playlistsLabel(inside.length, lang)].join(' · '),
        art: <FolderArt id={f.id} playlists={inside} size={size} />, made: Math.max(f.created, folderPlayed(f, times)), pin: pins[`folder:${f.id}`],
        menu: () => useFolderSheet.getState().open({ kind: 'menu', folderId: f.id }),
      });
    });
    (playlists ?? []).forEach((p) =>
      add({
        chip: 'playlists', kind: 'playlist', id: p.id, name: p.name, href: hrefOf('playlist', p.id), playlist: p, filed: inFolder.has(p.id),
        sub: [t('Playlist'), p.songCount != null ? songsLabel(p.songCount, lang) : null].filter(Boolean).join(' · '),
        art: cover(coverArtUrl(p.coverArt ?? p.id, COVER.thumb)), made: time(p.changed ?? p.created), pin: pins[`playlist:${p.id}`],
        menu: () => openMenu({ kind: 'playlist', playlist: p }),
      }),
    );
    (starred?.albums ?? []).forEach((a: Album) =>
      add({
        chip: 'albums', kind: 'album', id: a.id, name: a.name, href: hrefOf('album', a.id),
        sub: [t('Album'), a.artist].filter(Boolean).join(' · '), art: cover(coverArtUrl(a.coverArt ?? a.id, COVER.thumb)),
        made: time(a.starred), pin: pins[`album:${a.id}`], menu: () => openMenu({ kind: 'album', album: a }),
      }),
    );
    (starred?.artists ?? []).forEach((a: Artist) =>
      add({
        chip: 'artists', kind: 'artist', id: a.id, name: a.name, href: hrefOf('artist', a.id), sub: t('Artist'), round: true,
        art: cover(coverArtUrl(a.coverArt ?? a.id, COVER.thumb), true), made: time(a.starred), menu: () => openArtistMenu(a),
      }),
    );
    radios.forEach((r) =>
      add({
        chip: 'radios', kind: 'radio', id: r.seed.id, name: t('{artist} Radio', { artist: r.seed.name }), href: hrefOf('radio', r.seed.id),
        sub: t('Radio'), art: cover(coverArtUrl(r.seed.coverArt ?? r.seed.id, COVER.thumb)),
      }),
    );
    (stations ?? []).forEach((s) =>
      add({
        chip: 'radios', id: s.id, name: s.name, href: '/radio', sub: t('Station'),
        art: cover(coverArtUrl(s.coverArt, COVER.thumb), false, s.id), open: () => void playRadio(s), pin: pins[`radio:${s.id}`],
      }),
    );
    (podcasts ?? []).forEach((c) =>
      add({ chip: 'podcasts', id: c.id, name: c.title, href: `/podcast/${c.id}`, sub: [t('Podcast'), c.author].filter(Boolean).join(' · '), art: cover(podcastCover(c)), made: c.lastPublishedAt }),
    );
    return out;
  }, [playlists, folders, starred, stations, podcasts, radios, times, pins, t, lang, openMenu, size]);
}

const SORT_KEY = 'resonus.desktop.librarySort';

export function Library({ width, rail, toggleRail }: { width: number; rail: boolean; toggleRail: () => void }) {
  const t = useT();
  const path = usePathname();
  const client = useQueryClient();
  const [chip, setChip] = useState<Chip | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [alpha, setAlpha] = useState(() => localStorage.getItem(SORT_KEY) === 'alpha');
  const [naming, setNaming] = useState<string | null>(null);
  const [over, setOver] = useState('');
  const user = useAuthStore((s) => s.auth?.username);
  const dragged = useDrag((d) => d.song);
  const source = usePlayerStore((s) => s.sourceHref);
  const station = usePlayerStore((s) => (currentSong(s)?.url ? currentSong(s)?.id : undefined));
  const playing = usePlaying();
  const size = 48;
  const entries = useEntries(size);
  const lang = useSettings((s) => s.language);
  const { data: starred } = useQuery({ queryKey: ['starred'], queryFn: () => getStarred(), enabled: false });
  const toast = useToast((s) => s.show);

  const shown = useMemo(() => {
    // Radios have a chip of their own: nine new ones a day would bury the rest.
    let list = entries.filter((e) => !e.filed && (chip ? e.chip === chip : e.chip !== 'radios'));
    if (find?.trim()) list = entries.filter((e) => (!chip || e.chip === chip) && matches(find, e.name, e.sub));
    return list.sort((a, b) =>
      (a.pin ? 0 : 1) - (b.pin ? 0 : 1) || (a.pin && b.pin ? a.pin - b.pin : 0) ||
      (alpha ? a.name.localeCompare(b.name) : b.at - a.at || a.name.localeCompare(b.name)),
    );
  }, [entries, chip, find, alpha]);

  const create = async () => {
    const name = naming?.trim();
    setNaming(null);
    if (!name) return;
    try {
      const id = await createPlaylist(name);
      void client.invalidateQueries({ queryKey: ['playlists'] });
      router.push(`/playlist/${id}` as never);
    } catch {
      toast(t("Couldn't create the playlist"));
    }
  };

  const drop = async (e: Entry) => {
    if (!dragged) return;
    useDrag.setState({ song: null });
    try {
      await addToPlaylist(e.id, dragged.id);
      toast(t('Added to {name}', { name: e.name }));
      void client.invalidateQueries({ queryKey: ['playlist', e.id] });
      void client.invalidateQueries({ queryKey: ['playlists'] });
    } catch {
      toast(t("Couldn't complete the action"));
    }
  };

  const favorites: Entry = {
    key: 'favorites', chip: 'playlists', kind: 'favorites', id: '', name: t('Favorites'), href: '/favorites', at: 0,
    sub: [t('Playlist'), songsLabel(starred?.songs.length ?? 0, lang)].join(' · '), art: <FavoritesArt size={size} />,
  };
  const rows = (!chip || chip === 'playlists') && !find?.trim() ? [favorites, ...shown] : shown;

  const row = (e: Entry) => {
    const here = path === e.href && e.href !== '/radio';
    const now = e.kind ? source === e.href : station === e.id;
    const open = e.open ?? (() => router.push(e.href as never));
    const accepts = !!dragged && !!e.playlist && !e.playlist.readonly && (!e.playlist.owner || e.playlist.owner === user);
    return (
      <div
        key={e.key}
        role="button"
        tabIndex={0}
        title={rail ? e.name : undefined}
        className={`rs-item${here ? ' here' : ''}${now ? ' playing' : ''}${accepts && over === e.key ? ' drop' : ''}`}
        style={{ opacity: dragged && !accepts ? 0.4 : 1, justifyContent: rail ? 'center' : undefined }}
        onClick={() => !here && open()}
        onDoubleClick={() => e.kind && !now && void playThing(e.kind, e.id)}
        onKeyDown={(k) => k.key === 'Enter' && open()}
        onContextMenu={(m) => {
          if (!e.menu) return;
          m.preventDefault();
          m.stopPropagation();
          e.menu();
        }}
        onDragOver={(d) => {
          if (!accepts) return;
          d.preventDefault();
          setOver(e.key);
        }}
        onDragLeave={() => setOver('')}
        onDrop={(d) => {
          d.preventDefault();
          setOver('');
          void drop(e);
        }}
      >
        <div className="rs-art" style={{ width: size, height: size, borderRadius: e.round ? size / 2 : 4 }}>
          {e.art}
          {e.kind && !rail ? (
            <span
              className="go"
              aria-label={t('Play')}
              onClick={(c) => {
                c.stopPropagation();
                void playThing(e.kind!, e.id);
              }}
            >
              <Icon name={now && playing ? 'pause' : 'play'} size={22} color="#fff" />
            </span>
          ) : null}
        </div>
        {rail ? null : (
          <>
            <div className="txt">
              <div className="name rs-cut">{e.name}</div>
              <div className="rs-sub rs-cut">
                {e.pin ? <Icon name="pin" size={12} color={colors.accent} /> : null} {e.sub}
              </div>
            </div>
            {now && playing ? <Icon name="volume-high-outline" size={16} color={colors.accent} /> : null}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="rs rs-panel rs-lib" style={{ width }}>
      <div className="rs-head" style={rail ? { justifyContent: 'center', padding: '16px 0 8px' } : undefined}>
        <button className="rs-dim" title={rail ? t('Open your library') : t('Collapse your library')} aria-label={t('Your library')} onClick={toggleRail}>
          <Icon name={rail ? 'library-outline' : 'library'} size={24} color={colors.text} />
        </button>
        {rail ? null : (
          <>
            <b className="rs-link" style={{ flex: 1 }} onClick={() => goTab('/library')}>{t('Your library')}</b>
            <button className="rs-pill" aria-label={t('New playlist')} onClick={() => setNaming('')}>
              <Icon name="add" size={18} color={colors.text} /> {t('Create')}
            </button>
          </>
        )}
      </div>
      {rail ? null : (
        <>
          {naming === null ? null : (
            <div className="rs-tools">
              <label className="rs-find open">
                <input autoFocus placeholder={t('New playlist')} value={naming} onChange={(e) => setNaming(e.target.value)}
                  onKeyDown={(e) => (e.key === 'Enter' ? void create() : e.key === 'Escape' ? setNaming(null) : null)} />
                <button aria-label={t('Create')} onClick={() => void create()}><Icon name="checkmark" size={18} color={colors.accent} /></button>
              </label>
            </div>
          )}
          <div className="rs-chips">
            {chip ? (
              <button className="rs-chip" aria-label={t('Clear')} onClick={() => setChip(null)}><Icon name="close" size={16} color={colors.text} /></button>
            ) : null}
            {CHIPS.filter(([key]) => !chip || chip === key).map(([key, label]) => (
              <button key={key} className={`rs-chip${chip === key ? ' on' : ''}`} onClick={() => setChip(chip === key ? null : key)}>{t(label)}</button>
            ))}
          </div>
          <div className="rs-tools">
            <label className={`rs-find${find !== null ? ' open' : ''}`}>
              <button aria-label={t('Search in your library')} onClick={() => setFind(find === null ? '' : null)}>
                <Icon name="search" size={18} color={colors.textSecondary} />
              </button>
              {find === null ? null : (
                <input autoFocus placeholder={t('Search in your library')} value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setFind(null)} />
              )}
            </label>
            <span
              className="rs-sub rs-link"
              onClick={() => {
                localStorage.setItem(SORT_KEY, alpha ? 'recent' : 'alpha');
                setAlpha(!alpha);
              }}
            >
              {alpha ? t('A-Z') : t('Recents')}
            </span>
            <Icon name="list" size={16} color={colors.textSecondary} />
          </div>
        </>
      )}
      <div className="rs-scroll">{rows.map(row)}</div>
    </div>
  );
}
