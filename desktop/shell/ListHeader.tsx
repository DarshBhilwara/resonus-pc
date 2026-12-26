/** The top of an album, a playlist, a radio or Favorites in the desktop layout:
 *  the cover beside a title as large as it fits, and the buttons under them. */
import { router, usePathname } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { Cover } from '@/components/Cover';
import { ExplicitBadge } from '@/components/ExplicitBadge';
import { DownloadMeta } from '@/components/HeaderDownload';
import Icon from '@/components/Icon';
import { useScreenSize } from '@/hooks/useScreenSize';
import { useT } from '@/i18n';
import { colors, useTheme } from '@/theme';

import { DesktopColumns } from './DesktopRow';

type Props = {
  title: string;
  titleNote?: string;
  subtitle?: string;
  onSubtitlePress?: () => void;
  artistImageUri?: string;
  description?: string;
  meta?: string;
  explicit?: boolean;
  /** What is downloading: its figures take the place of `meta` meanwhile. */
  downloadKey?: string;
  genres?: string[];
  coverUri?: string;
  onCoverPress?: () => void;
  /** Draws the picture itself, at this size. */
  renderCover?: (size: number) => ReactNode;
  hideCover?: boolean;
  /** The picture of a page without a cover (Favorites). */
  titleArt?: ReactNode;
  playing: boolean;
  shuffling: boolean;
  onPlay: () => void;
  onShuffle: () => void;
  onSort?: () => void;
  onMenu?: () => void;
  /** The app's own heart and download buttons. */
  buttons: ReactNode;
  find?: { value: string; set: (text: string) => void; hint: string };
  addAction?: { label: string; onPress: () => void };
  numbered: boolean;
  album: boolean;
  empty: boolean;
};

/** Large for a short name, smaller for a long one, and for a narrow page. */
function titleSize(title: string, width: number): number {
  const room = Math.max(260, width - 320);
  return Math.round(Math.max(28, Math.min(88, (room / Math.max(6, Math.min(title.length, 26))) * 1.75)));
}

const kindOf = (path: string) =>
  path.startsWith('/album') ? 'Album' : path.startsWith('/playlist') ? 'Playlist' : path.startsWith('/podcast') ? 'Podcast' : path.startsWith('/artist-radio') ? 'Radio' : null;

export function DesktopListHeader(p: Props) {
  useTheme();
  const t = useT();
  const { width } = useScreenSize();
  const [all, setAll] = useState(false);
  const size = width < 760 ? 168 : 232;
  const kind = kindOf(usePathname());
  // The label over the title says it already.
  const meta = kind && p.meta?.startsWith(`${t(kind)} · `) ? p.meta.slice(t(kind).length + 3) : p.meta;
  return (
    <div className="rs-inpage">
      <div className="rs-hero">
        {p.hideCover && !p.renderCover ? p.titleArt : (
          <div className="pic" style={{ width: size, height: size }} onClick={p.onCoverPress}>
            {p.renderCover ? p.renderCover(size) : <Cover uri={p.coverUri} size={size} />}
          </div>
        )}
        <div className="txt">
          {kind ? <span style={{ fontWeight: 600 }}>{t(kind)}</span> : null}
          <h1 style={{ fontSize: titleSize(p.title, width) }}>{p.title}</h1>
          {p.titleNote ? <span className="rs-sub">{p.titleNote}</span> : null}
          {p.description?.trim() ? (
            <div className={`desc${all ? ' all' : ''}`} onClick={() => setAll(!all)}>{p.description.trim()}</div>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {p.artistImageUri ? (
              <span style={{ borderRadius: 12, overflow: 'hidden', height: 24 }}><Cover uri={p.artistImageUri} size={24} /></span>
            ) : null}
            {p.subtitle ? (
              <b className={p.onSubtitlePress ? 'rs-link' : undefined} onClick={p.onSubtitlePress}>{p.subtitle}</b>
            ) : null}
            {p.explicit ? <ExplicitBadge status="explicit" /> : null}
            <DownloadMeta groupKey={p.downloadKey} style={{ fontSize: 14 }}>
              {meta ? <span style={{ opacity: 0.8 }}>{p.subtitle ? '· ' : ''}{meta}</span> : null}
            </DownloadMeta>
          </div>
          {p.genres?.length ? (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {p.genres.map((g) => (
                <span key={g} className="rs-link rs-sub" onClick={() => router.push(`/genre/${encodeURIComponent(g)}` as never)}>{g}</span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="rs-acts">
        <button className="big" disabled={p.empty} aria-label={p.playing ? t('Pause') : t('Play')} onClick={p.onPlay}>
          <Icon name={p.playing ? 'pause' : 'play'} size={26} color={colors.onAccent} />
        </button>
        <button className="rs-dim" aria-label={t('Shuffle')} disabled={p.empty} onClick={p.onShuffle}>
          <Icon name="shuffle" size={28} color={p.shuffling ? colors.accent : colors.text} />
        </button>
        {p.buttons}
        {p.addAction ? (
          <button className="rs-dim" title={p.addAction.label} aria-label={p.addAction.label} onClick={p.addAction.onPress}>
            <Icon name="add-circle-outline" size={28} color={colors.text} />
          </button>
        ) : null}
        {p.onMenu ? (
          <button className="rs-dim" aria-label={t('More options')} onClick={p.onMenu}>
            <Icon name="ellipsis-horizontal" size={26} color={colors.text} />
          </button>
        ) : null}
        <span className="sp" />
        {p.find ? (
          <label className="box">
            <Icon name="search" size={16} color={colors.textSecondary} />
            <input placeholder={p.find.hint} value={p.find.value} onChange={(e) => p.find!.set(e.target.value)} />
          </label>
        ) : null}
        {p.onSort ? (
          <button className="rs-dim" title={t('Sort')} aria-label={t('Sort')} onClick={p.onSort}>
            <Icon name="swap-vertical" size={20} color={colors.text} />
          </button>
        ) : null}
      </div>
      {p.empty ? null : <DesktopColumns numbered={p.numbered} album={p.album} />}
    </div>
  );
}
