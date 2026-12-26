/** Along the bottom: the song, the controls and the seek bar, and the rest. */
import { router, usePathname } from 'expo-router';
import { useState, type CSSProperties } from 'react';
import { ActivityIndicator } from 'react-native';

import { COVER, songCoverUrl } from '@/api/data';
import { episodeHeart } from '@/api/podcasts';
import { Cover } from '@/components/Cover';
import { FavoriteButton } from '@/components/FavoriteButton';
import Icon from '@/components/Icon';
import { OutputSheet } from '@/components/OutputSheet';
import { useFavoriteIds } from '@/hooks/useFavoriteIds';
import { usePlayGlyph } from '@/hooks/usePlayGlyph';
import { useT } from '@/i18n';
import { stationOf } from '@/lib/stationLook';
import { formatDuration } from '@/lib/format';
import { pushOnce } from '@/lib/pushOnce';
import { useJam } from '@/store/jam';
import { currentSong, usePlayerStore } from '@/store/player';
import { useSettings } from '@/store/settings';
import { colors } from '@/theme';

import { enterMini } from '../runtime/mini';
import { usePanel } from '../runtime/panelSize';
import { useDesktopSettings } from '../runtime/settings';
import { albumHref } from '@/lib/albumHref';
import { ArtistLinks } from './DesktopRow';
import { goTab } from './TopBar';

const at = (share: number) => ({ '--at': `${Math.min(100, Math.max(0, share * 100))}%` }) as CSSProperties;

function Seek({ fallback, live }: { fallback: number; live: boolean }) {
  const t = useT();
  const position = usePlayerStore((s) => s.positionSec);
  const duration = usePlayerStore((s) => s.durationSec) || fallback;
  const seekTo = usePlayerStore((s) => s.seekTo);
  const remaining = useSettings((s) => s.showRemainingTime);
  const setRemaining = useSettings((s) => s.setShowRemainingTime);
  // While it is held the numbers follow the hand and not the song.
  const [held, setHeld] = useState<number | null>(null);
  const shown = held ?? position;
  const release = () => {
    if (held === null) return;
    seekTo(held);
    setHeld(null);
  };
  if (live) return <div className="rs-time" style={{ justifyContent: 'center' }}>{t('Live')}</div>;
  return (
    <div className="rs-time">
      <span>{formatDuration(shown)}</span>
      <input
        className="rs-range" type="range" min={0} max={duration || 1} step={0.1} value={shown} style={at(duration ? shown / duration : 0)}
        aria-label={t('Playback position')} onChange={(e) => setHeld(Number(e.target.value))} onPointerUp={release} onKeyUp={release}
      />
      <span className="rs-link" onClick={() => setRemaining(!remaining)}>
        {remaining ? `-${formatDuration(Math.max(0, duration - shown))}` : formatDuration(duration)}
      </span>
    </div>
  );
}

function Volume() {
  const t = useT();
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const [before, setBefore] = useState(0.5);
  return (
    <div className="vol" onWheel={(e) => setVolume(Math.min(1, Math.max(0, volume - Math.sign(e.deltaY) * 0.05)))}>
      <button
        className="rs-dim plain"
        aria-label={volume ? t('Mute') : t('Unmute')}
        onClick={() => {
          if (volume) setBefore(volume);
          setVolume(volume ? 0 : before);
        }}
      >
        <Icon name={volume ? 'volume-high-outline' : 'volume-mute-outline'} size={20} color={colors.text} />
      </button>
      <input className="rs-range" type="range" min={0} max={1} step={0.01} value={volume} style={at(volume)} aria-label={t('Volume')} onChange={(e) => setVolume(Number(e.target.value))} />
    </div>
  );
}

export function PlayerBar({ width, room }: { width: number; room: boolean }) {
  const t = useT();
  const path = usePathname();
  const song = usePlayerStore(currentSong);
  const { toggle, next, previous, toggleShuffle, cycleRepeat } = usePlayerStore.getState();
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const stream = usePlayerStore((s) => s.streamInfo);
  const guest = useJam((s) => s.role === 'guest');
  // Next and Previous are the leader's, unless everybody may press them.
  const held = useJam((s) => s.role === 'guest' && s.state?.ctl !== 'all');
  const waiting = useJam((s) => s.waiting !== null);
  const glyph = usePlayGlyph(waiting);
  const favIds = useFavoriteIds(true);
  const view = usePanel((s) => s.view);
  const show = usePanel((s) => s.show);
  const mini = useDesktopSettings((d) => d.settings.miniWindow);
  const [output, setOutput] = useState(false);
  const live = !!song?.url && !song.vod;
  const lyrics = path === '/lyrics';

  const button = (icon: Parameters<typeof Icon>[0]['name'], label: string, on: boolean, run: () => void, off = false) => (
    <button className={`rs-dim${on ? ' on' : ''}`} title={label} aria-label={label} disabled={off} onClick={run}>
      <Icon name={icon} size={20} color={on ? colors.accent : colors.text} />
    </button>
  );

  return (
    <div className="rs rs-bar" id="desktop-mini-player">
      <div className="rs-now">
        {song ? (
          <>
            <div style={{ cursor: 'pointer', borderRadius: 4, overflow: 'hidden', flexShrink: 0 }} title={t('Now playing')} onClick={() => (room ? show(view === 'now' ? null : 'now') : pushOnce('/player'))}>
              <Cover uri={songCoverUrl(song, COVER.thumb)} size={56} station={stationOf(song)} />
            </div>
            <div className="txt">
              <div className={`rs-cut${song.albumId && !song.url ? ' rs-link' : ''}`} onClick={() => song.albumId && !song.url && router.push(albumHref(song) as never)}>{song.title}</div>
              <div className="rs-sub rs-cut">{stream ? [stream.artist, stream.title].filter(Boolean).join(' · ') : <ArtistLinks song={song} />}</div>
            </div>
            {live ? null : <FavoriteButton id={song.id} starred={!!favIds?.has(song.id)} size={20} podcast={episodeHeart(song)} />}
          </>
        ) : null}
      </div>
      <div className="rs-mid">
        <div className="rs-keys">
          {held ? (
            <button className="rs-pill" onClick={() => show('queue')}><Icon name="heart" size={16} color={colors.text} />{t('Vote')}</button>
          ) : (
            <>
              {button('shuffle', t('Shuffle'), shuffle, toggleShuffle, guest || !song)}
              <button className="rs-dim" aria-label={t('Previous')} disabled={!song} onClick={previous}><Icon name="play-skip-back" size={22} color={colors.text} /></button>
            </>
          )}
          <button className="rs-play" aria-label={glyph.glyph === 'pause' ? t('Pause') : t('Play')} disabled={!song} onClick={() => { glyph.release(); toggle(); }}>
            {glyph.glyph === 'spinner' ? <ActivityIndicator size="small" color={colors.background} /> : <Icon name={glyph.glyph} size={18} color={colors.background} />}
          </button>
          {held ? (
            <button className="rs-pill" onClick={() => { goTab('/search'); setTimeout(() => document.querySelector<HTMLInputElement>('.rs-search input')?.focus(), 50); }}>
              <Icon name="add" size={16} color={colors.text} />{t('Add song')}
            </button>
          ) : (
            <>
              <button className="rs-dim" aria-label={t('Next')} disabled={!song} onClick={next}><Icon name="play-skip-forward" size={22} color={colors.text} /></button>
              {button(repeat === 'one' ? 'repeat-outline' : 'repeat', t('Repeat'), repeat !== 'off', cycleRepeat, guest || !song)}
            </>
          )}
        </div>
        <Seek fallback={song?.duration ?? 0} live={live} />
      </div>
      <div className="rs-side">
        {room ? button('albums-outline', t('Now playing'), view === 'now', () => show(view === 'now' ? null : 'now')) : null}
        {button('mic-outline', t('Lyrics'), lyrics, () => (lyrics ? router.back() : pushOnce('/lyrics')), !song || live)}
        {button('list-outline', t('Queue'), room ? view === 'queue' : path === '/queue', () => (room ? show(view === 'queue' ? null : 'queue') : pushOnce('/queue')))}
        {width >= 1000 ? button('tv-outline', t('Devices'), false, () => setOutput(true)) : null}
        <Volume />
        {mini && width >= 1100 ? button('copy-outline', t('Mini window'), false, () => void enterMini()) : null}
        {button('expand-outline', t('Full screen'), false, () => pushOnce('/player'), !song)}
      </div>
      <OutputSheet visible={output} onClose={() => setOutput(false)} />
    </div>
  );
}
