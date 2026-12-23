/** The right-click menu on a song, wherever one is drawn (see songAt). */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { createPortal } from 'react-dom';

import { canGoIntoPlaylist } from '@/api/data';
import Icon from '@/components/Icon';
import { useT } from '@/i18n';
import { albumHref } from '@/lib/albumHref';
import { artistTargets } from '@/lib/artistNav';
import { useArtistPicker } from '@/store/artistPicker';
import { useAuthStore } from '@/store/auth';
import { currentSong, usePlayerStore } from '@/store/player';
import { usePlaylistPicker } from '@/store/playlistPicker';
import { useSongMenu } from '@/store/songMenu';
import { useToast } from '@/store/toast';
import { colors, fontSize, radius, spacing, themed, useTheme } from '@/theme';

import { useDesktopSettings } from './settings';
import { songAt, type SongHit } from './songAt';

const WIDTH = 230;
const ROW = 36;

type Item = { icon: keyof typeof Icon.glyphMap; label: string; run: () => void } | null;

export function ContextMenu() {
  useTheme();
  const t = useT();
  const enabled = useDesktopSettings((d) => d.settings.rightClickMenu);
  const [at, setAt] = useState<(SongHit & { x: number; y: number }) | null>(null);

  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const el = e.target as Element | null;
      // A text box keeps its own menu, with Paste in it.
      if (el?.closest('input, textarea')) return;
      e.preventDefault();
      if (!enabled || !el) return setAt(null);
      const mini = el.closest('#desktop-mini-player');
      const playing = mini ? currentSong(usePlayerStore.getState()) : null;
      const hit = playing ? { song: playing } : songAt(el);
      setAt(hit ? { ...hit, x: e.clientX, y: e.clientY } : null);
    };
    window.addEventListener('contextmenu', onMenu);
    return () => window.removeEventListener('contextmenu', onMenu);
  }, [enabled]);

  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [at]);

  if (!at) return null;
  const { song, queueIndex, context } = at;
  const p = usePlayerStore.getState();
  const toast = useToast.getState().show;
  const artists = song.podcastChannelId ? [] : artistTargets(song);
  const upcoming = queueIndex !== undefined && queueIndex > p.index;

  const items: Item[] = [
    {
      icon: 'play-forward-outline',
      label: t('Play next'),
      run: () => {
        p.playNext(song);
        toast(t('Playing next'));
      },
    },
    {
      icon: 'list-outline',
      label: t('Add to queue'),
      run: () => {
        p.addToQueue(song);
        toast(t('Added to queue'));
      },
    },
    upcoming
      ? {
          icon: 'trash-outline',
          label: t('Remove from queue'),
          run: () =>
            void p.removeAt(queueIndex).then((undo) => {
              if (undo) toast(t('Removed from queue'), { label: t('Undo'), run: undo });
            }),
        }
      : null,
    canGoIntoPlaylist(song)
      ? { icon: 'add', label: t('Add to a playlist'), run: () => usePlaylistPicker.getState().open([song]) }
      : null,
    canGoIntoPlaylist(song) && !useAuthStore.getState().offline
      ? { icon: 'radio-outline', label: t('Start radio'), run: () => void p.startRadio(song, song.title) }
      : null,
    song.albumId && !song.podcastChannelId
      ? { icon: 'disc-outline', label: t('Go to album'), run: () => router.push(albumHref(song) as never) }
      : null,
    artists.length
      ? {
          icon: 'person-outline',
          label: t('Go to artist'),
          run: () =>
            artists.length > 1
              ? useArtistPicker.getState().open(artists)
              : router.push(`/artist/${artists[0].id}` as never),
        }
      : null,
    {
      icon: 'ellipsis-horizontal',
      label: t('More options'),
      run: () => useSongMenu.getState().open(song, context),
    },
  ];
  const shown = items.filter((i) => i !== null);
  const height = shown.length * ROW + spacing.xs * 2;
  // Inside the window whatever corner was clicked.
  const left = Math.max(4, Math.min(at.x, window.innerWidth - WIDTH - 4));
  const top = Math.max(4, Math.min(at.y, window.innerHeight - height - 4));

  return createPortal(
    <View style={styles.layer}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setAt(null)} />
      <View style={[styles.menu, { left, top }]} accessibilityRole="menu">
        {shown.map((item) => (
          <Pressable
            key={item.label}
            accessibilityRole="menuitem"
            style={(s) => [styles.item, (s as { hovered?: boolean }).hovered && styles.hover]}
            onPress={() => {
              setAt(null);
              item.run();
            }}
          >
            <Icon name={item.icon} size={18} color={colors.textSecondary} />
            <Text style={styles.label} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>,
    document.body,
  );
}

const styles = themed((colors) => ({
  layer: { position: 'fixed' as 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 50 },
  menu: {
    position: 'absolute',
    width: WIDTH,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceHighlight,
    boxShadow: '0px 8px 24px rgba(0, 0, 0, 0.45)',
  },
  item: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md },
  hover: { backgroundColor: colors.highlight },
  label: { flex: 1, color: colors.text, fontSize: fontSize.sm },
}));
