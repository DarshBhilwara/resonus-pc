/**
 * A song's row in the desktop layout: number, title and artist, album, heart,
 * length. A double click plays it (as does the number, which turns into a play
 * button under the mouse); Ctrl+click starts picking several.
 */
import { router } from 'expo-router';
import type { ReactNode } from 'react';

import { COVER, songCoverUrl, type Song } from '@/api/data';
import { episodeHeart, heartedSong, NO_FAVORITES } from '@/api/podcasts';
import { streamReachable } from '@/api/subsonic';
import { Cover } from '@/components/Cover';
import { ExplicitBadge } from '@/components/ExplicitBadge';
import { FavoriteButton } from '@/components/FavoriteButton';
import Icon from '@/components/Icon';
import { PlayingBars } from '@/components/PlayingBars';
import { useFavoriteIds } from '@/hooks/useFavoriteIds';
import { useSongServer } from '@/hooks/useSongServer';
import { useT } from '@/i18n';
import { stationOf } from '@/lib/stationLook';
import { albumHref } from '@/lib/albumHref';
import { artistTargets } from '@/lib/artistNav';
import { guestsLine } from '@/lib/artistSeparators';
import { qualityTag } from '@/lib/audioQuality';
import { formatDuration } from '@/lib/format';
import { useAuthStore } from '@/store/auth';
import { useDownloads } from '@/store/downloads';
import { usePlaying } from '@/store/jam';
import { useSettings } from '@/store/settings';
import { useSongMenu, type SongMenuContext } from '@/store/songMenu';
import { useToast } from '@/store/toast';
import { colors, useTheme } from '@/theme';

import { DragSong } from '../runtime/DragToPlaylist';

export interface DesktopRowProps {
  song: Song;
  position?: number;
  isCurrent?: boolean;
  menuContext?: SongMenuContext;
  showFavorite?: boolean;
  podcastFavIds?: Set<string>;
  showArtwork?: boolean;
  showMenu?: boolean;
  /** The artist the page already names: the line keeps only who joins them. */
  pageArtist?: string;
  onLongPress?: () => void;
  onPress: () => void;
  onPressIn?: () => void;
}

export function ArtistLinks({ song, className, pageArtist }: { song: Song; className?: string; pageArtist?: string }) {
  const line = guestsLine(song.artist, song.artists, pageArtist);
  if (!line) return null;
  const all = song.podcastChannelId ? [] : artistTargets({ ...song, contributors: undefined });
  const own = pageArtist?.trim().toLowerCase();
  const list = line === song.artist ? all : all.filter((a) => a.name.trim().toLowerCase() !== own);
  if (!list.length) return <span className={className}>{line}</span>;
  const out: ReactNode[] = [];
  list.forEach((a, i) => {
    if (i) out.push(', ');
    out.push(
      <span
        key={a.id}
        className="rs-link"
        onClick={(e) => {
          e.stopPropagation();
          router.push(`/artist/${a.id}` as never);
        }}
      >
        {a.name}
      </span>,
    );
  });
  return <span className={className}>{out}</span>;
}

export function DesktopRow({
  song, position, isCurrent, menuContext, showFavorite = true, podcastFavIds, showArtwork, showMenu = true, pageArtist, onLongPress, onPress, onPressIn,
}: DesktopRowProps) {
  useTheme();
  const t = useT();
  const playing = usePlaying();
  const favIds = useFavoriteIds(showFavorite);
  const favorited = showFavorite && heartedSong(song, podcastFavIds ?? NO_FAVORITES, favIds);
  const downloaded = useDownloads((s) => !!s.files[song.id]);
  const offline = useAuthStore((s) => s.offline);
  const off = offline ? !song.localUri && !downloaded && !streamReachable(song) : !!song.unavailable;
  const numbered = position !== undefined;
  // Settings › Appearance › Lists, as the phone's row reads them.
  const showRating = useSettings((s) => s.showListRating);
  const density = useSettings((s) => s.listDensity);
  const quality = useSettings((s) => s.showQualityTag) && !song.podcastChannelId ? qualityTag(song) : null;
  const server = useSongServer(song.podcastChannelId ? undefined : song.id);
  const art = density === 'compact' ? 32 : density === 'spacious' ? 48 : 40;
  const play = () => {
    if (off) return useToast.getState().show(t('Not available offline'));
    onPressIn?.();
    onPress();
  };
  // No cover is an album's own page, where every row would name that album.
  const vars = {
    '--num': numbered ? '32px' : '0px',
    ...(showArtwork ? {} : { '--alb': '0px' }),
    height: density === 'compact' ? 44 : density === 'spacious' ? 68 : undefined,
  } as object;
  const glyph = isCurrent && playing ? 'pause' : 'play';
  return (
    <DragSong song={song} off={off}>
      <div className="rs-list">
        <div
          className={`rs-row${isCurrent ? ' now' : ''}${off ? ' off' : ''}`}
          style={vars}
          tabIndex={0}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) onLongPress?.();
          }}
          onDoubleClick={play}
          onKeyDown={(e) => {
            if (e.key === 'Enter') play();
          }}
        >
          <div className="num">
            {numbered ? (
              <>
                <span className="no">{isCurrent && playing ? <PlayingBars /> : position}</span>
                <span className="go" onClick={play} aria-label={t('Play')}>
                  <Icon name={glyph} size={18} color={colors.text} />
                </span>
              </>
            ) : null}
          </div>
          <div className="main">
            {showArtwork ? (
              <div className="rs-art" style={{ width: art, height: art, borderRadius: 4 }}>
                <Cover uri={songCoverUrl(song, COVER.thumb)} size={art} station={stationOf(song)} />
                {numbered ? null : (
                  <span className="go" style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.55)', alignItems: 'center', justifyContent: 'center' }} onClick={play}>
                    <Icon name={glyph} size={18} color="#fff" />
                  </span>
                )}
              </div>
            ) : null}
            <div className="txt">
              <div className="t rs-cut">{song.title}</div>
              <div className="line">
                {downloaded ? <Icon name="arrow-down-circle" size={13} color={colors.accent} /> : null}
                <ExplicitBadge status={song.explicitStatus} />
                <ArtistLinks song={song} className="sub rs-cut" pageArtist={pageArtist} />
                {server ? <span className="sub rs-cut">{server}</span> : null}
                {quality ? <span className="sub" style={{ opacity: 0.7, flexShrink: 0 }}>{quality}</span> : null}
                {showRating && song.userRating ? (
                  <span style={{ display: 'flex', flexShrink: 0 }} aria-label={t('Rate {n} stars', { n: song.userRating })}>
                    {Array.from({ length: song.userRating }, (_, i) => <Icon key={i} name="star" size={12} color={colors.accent} />)}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <div className="alb sub rs-cut">
            {showArtwork && song.album ? (
              song.albumId && !song.podcastChannelId ? (
                <span className="rs-link" onClick={() => router.push(albumHref(song) as never)}>{song.album}</span>
              ) : (
                song.album
              )
            ) : null}
          </div>
          <div className={`mid${favorited ? '' : ' hide'}`} onDoubleClick={(e) => e.stopPropagation()}>
            {showFavorite && !song.url ? (
              <FavoriteButton id={song.id} starred={favorited} undo size={18} podcast={episodeHeart(song)} />
            ) : null}
          </div>
          <div className="end">{song.duration ? formatDuration(song.duration) : ''}</div>
          {showMenu ? <div
            className="mid hide rs-link"
            role="button"
            aria-label={t('More options')}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => useSongMenu.getState().open(song, menuContext)}
          >
            <Icon name="ellipsis-horizontal" size={18} color={colors.text} />
          </div> : null}
        </div>
      </div>
    </DragSong>
  );
}

/** The names over the columns. */
export function DesktopColumns({ numbered, album }: { numbered?: boolean; album?: boolean }) {
  const t = useT();
  const vars = { '--num': numbered ? '32px' : '0px', ...(album ? {} : { '--alb': '0px' }) } as object;
  return (
    <div className="rs-list">
      <div className="rs-cols" style={vars}>
        <span className="num">{numbered ? '#' : ''}</span>
        <span>{t('Title')}</span>
        <span className="alb">{album ? t('Album') : ''}</span>
        <span />
        <span className="end"><Icon name="time-outline" size={16} color={colors.textSecondary} /></span>
        <span />
      </div>
    </div>
  );
}
