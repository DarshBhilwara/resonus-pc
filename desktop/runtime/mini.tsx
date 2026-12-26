/** The mini window: the same window made small and kept on top (desktop.rs),
 *  with just the song and its buttons drawn over the app. */
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

import { COVER, songCoverUrl } from '@/api/data';
import { Cover } from '@/components/Cover';
import Icon from '@/components/Icon';
import { useT } from '@/i18n';
import { stationOf } from '@/lib/stationLook';
import { colors, fontSize, spacing, themed, useTheme } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

function usePlayerStore<T>(select: (s: import('@/store/player').PlayerState) => T): T {
  return (require('@/store/player') as typeof import('@/store/player')).usePlayerStore(select);
}

/** What the window was like before, to put it back. */
let before = { width: 440, height: 900, maximized: false };

export const useMini = create<{ on: boolean }>(() => ({ on: false }));

export async function enterMini() {
  if (!isDesktop || useMini.getState().on || !useDesktopSettings.getState().settings.miniWindow) return;
  before = { width: window.innerWidth, height: window.innerHeight, maximized: await getCurrentWindow().isMaximized() };
  useMini.setState({ on: true });
  await invoke('mini_window', { on: true, ...before });
}

export async function leaveMini() {
  if (!useMini.getState().on) return;
  await invoke('mini_window', { on: false, ...before });
  useMini.setState({ on: false });
}

export const toggleMini = () => (useMini.getState().on ? leaveMini() : enterMini());

function Button({ icon, label, onPress, size = 22 }: { icon: keyof typeof Icon.glyphMap; label: string; onPress: () => void; size?: number }) {
  return (
    <Pressable hitSlop={6} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Icon name={icon} size={size} color={colors.text} />
    </Pressable>
  );
}

function Progress({ fallback }: { fallback: number }) {
  const position = usePlayerStore((s) => s.positionSec);
  const duration = usePlayerStore((s) => s.durationSec) || fallback;
  const share = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${share * 100}%` }]} />
    </View>
  );
}

export function MiniWindow() {
  const on = useMini((s) => s.on);
  return on ? <Small /> : null;
}

function Small() {
  useTheme();
  const t = useT();
  // Overlay scrollbars of the page behind would paint over the small window.
  useEffect(() => {
    const root = document.getElementById('root');
    if (root) root.style.visibility = 'hidden';
    return () => {
      if (root) root.style.visibility = '';
    };
  }, []);
  const song = usePlayerStore((s) => s.queue[s.index]);
  const playing = usePlayerStore((s) => s.isPlaying);
  const p = () => (require('@/store/player') as typeof import('@/store/player')).usePlayerStore.getState();
  // Without a title bar, this is what the window is moved by.
  const drag = { onPointerDown: () => void getCurrentWindow().startDragging() };
  return createPortal(
    <View style={styles.root}>
      <View {...(drag as object)}>
        {song ? <Cover uri={songCoverUrl(song, COVER.thumb)} size={80} station={stationOf(song)} /> : <View style={styles.noCover} />}
      </View>
      <View style={styles.side}>
        <View style={styles.text} {...(drag as object)}>
          <Text style={styles.title} numberOfLines={1}>
            {song?.title ?? t('Nothing playing')}
          </Text>
          <Text style={styles.artist} numberOfLines={1}>
            {song?.artist ?? ''}
          </Text>
        </View>
        <View style={styles.buttons}>
          <Button icon="play-skip-back" label={t('Previous')} onPress={() => p().previous()} />
          <Button icon={playing ? 'pause' : 'play'} size={28} label={playing ? t('Pause') : t('Play')} onPress={() => p().toggle()} />
          <Button icon="play-skip-forward" label={t('Next')} onPress={() => p().next()} />
          <View style={{ flex: 1 }} />
          <Button icon="expand-outline" label={t('Back to the full window')} onPress={() => void leaveMini()} />
        </View>
        <Progress fallback={song?.duration ?? 0} />
      </View>
    </View>,
    document.body,
  );
}

const styles = themed((colors) => ({
  root: {
    position: 'fixed' as 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    zIndex: 100,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.background,
  },
  noCover: { width: 80, height: 80, borderRadius: 8, backgroundColor: colors.surfaceHighlight },
  side: { flex: 1, gap: spacing.xs },
  text: { cursor: 'move' as 'auto' },
  title: { color: colors.text, fontSize: fontSize.md, fontWeight: '500' },
  artist: { color: colors.textSecondary, fontSize: fontSize.xs },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.highlight, overflow: 'hidden' },
  fill: { height: 3, backgroundColor: colors.accent },
}));
