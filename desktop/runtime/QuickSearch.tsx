/** Ctrl+K: type, arrow to it, Enter. Songs play, albums and artists open. */
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

import { COVER, coverArtUrl, search, songCoverUrl } from '@/api/data';
import { Cover } from '@/components/Cover';
import Icon from '@/components/Icon';
import { useDebounce } from '@/hooks/useDebounce';
import { useT } from '@/i18n';
import { queryClient } from '@/lib/query';
import { usePlayerStore } from '@/store/player';
import { useToast } from '@/store/toast';
import { colors, fontSize, radius, spacing, themed, useTheme } from '@/theme';

import { useDesktopSettings } from './settings';

export const useQuickSearch = create<{ open: boolean }>(() => ({ open: false }));

type Result = {
  key: string;
  title: string;
  sub: string;
  cover?: string;
  icon?: keyof typeof Icon.glyphMap;
  run: (queue: boolean) => void;
};

/** How many of each kind are listed: enough to see, few enough to arrow through. */
const PER_KIND = 5;

export function QuickSearch() {
  const enabled = useDesktopSettings((d) => d.settings.quickSearch);
  const open = useQuickSearch((s) => s.open);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (enabled) useQuickSearch.setState((s) => ({ open: !s.open }));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enabled]);

  return enabled && open ? <Box /> : null;
}

const close = () => useQuickSearch.setState({ open: false });

function Box() {
  useTheme();
  const t = useT();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query.trim(), 200);
  const [at, setAt] = useState(0);
  const settings = useDesktopSettings((d) => d.settings);
  const input = useRef<TextInput>(null);
  useEffect(() => input.current?.focus(), []);

  const { data, isFetching, isError } = useQuery(
    { queryKey: ['search', debounced], queryFn: () => search(debounced), enabled: debounced.length > 1 },
    // Mounted beside the app's own provider, so it is handed over.
    queryClient,
  );

  const go = (path: string) => () => router.push(path as never);
  const pages: Result[] = [
    settings.listeningStats && { key: 'stats', title: t('Listening stats'), icon: 'stats-chart-outline', run: go('/stats') },
    settings.smartPlaylists && { key: 'smart', title: t('Smart playlists'), icon: 'sparkles-outline', run: go('/smart') },
    { key: 'settings', title: t('Settings'), icon: 'settings-outline', run: go('/settings') },
  ]
    .filter((p): p is { key: string; title: string; icon: keyof typeof Icon.glyphMap; run: () => void } => !!p)
    .map((p) => ({ ...p, sub: '' }))
    .filter((p) => p.title.toLowerCase().includes(query.trim().toLowerCase()));

  const found: Result[] =
    debounced.length > 1 && data
      ? [
          ...data.songs.slice(0, PER_KIND).map((s) => ({
            key: `s${s.id}`,
            title: s.title,
            sub: s.artist ?? '',
            cover: songCoverUrl(s, COVER.thumb),
            run: (queue: boolean) => {
              if (queue) {
                usePlayerStore.getState().addToQueue(s);
                useToast.getState().show(t('Added to queue'));
              } else void usePlayerStore.getState().playQueue([s], 0, s.album ?? s.title);
            },
          })),
          ...data.artists.slice(0, PER_KIND).map((a) => ({
            key: `r${a.id}`,
            title: a.name,
            sub: t('Artist'),
            cover: coverArtUrl(a.coverArt ?? a.id, COVER.thumb),
            run: go(`/artist/${a.id}`),
          })),
          ...data.albums.slice(0, PER_KIND).map((a) => ({
            key: `a${a.id}`,
            title: a.name,
            sub: [t('Album'), a.artist].filter(Boolean).join(' · '),
            cover: coverArtUrl(a.coverArt ?? a.id, COVER.thumb),
            run: go(`/album/${a.id}`),
          })),
        ]
      : [];
  const results = [...found, ...pages];
  const selected = Math.min(at, Math.max(0, results.length - 1));

  const run = (r: Result | undefined, queue = false) => {
    if (!r) return;
    close();
    r.run(queue);
  };

  const onKey = (e: { nativeEvent: { key: string }; preventDefault: () => void }) => {
    const key = e.nativeEvent.key;
    if (key === 'Escape') close();
    else if (key === 'ArrowDown') setAt(Math.min(selected + 1, results.length - 1));
    else if (key === 'ArrowUp') setAt(Math.max(selected - 1, 0));
    else if (key === 'Enter') run(results[selected], !!(e.nativeEvent as { shiftKey?: boolean }).shiftKey);
    else return;
    e.preventDefault();
  };

  return createPortal(
    <View style={styles.layer}>
      <Pressable style={styles.shade} onPress={close} accessibilityLabel={t('Close')} />
      <View style={styles.box}>
        <TextInput
          ref={input}
          style={styles.input}
          value={query}
          onChangeText={(v) => {
            setQuery(v);
            setAt(0);
          }}
          onKeyPress={onKey}
          placeholder={t('Search songs, albums, artists')}
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
        />
        <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
          {results.map((r, i) => (
            <Pressable
              key={r.key}
              style={[styles.row, i === selected && styles.selected]}
              onPress={() => run(r)}
              onHoverIn={() => setAt(i)}
              ref={i === selected ? (el) => (el as unknown as Element | null)?.scrollIntoView?.({ block: 'nearest' }) : undefined}
            >
              {r.icon ? (
                <View style={styles.icon}>
                  <Icon name={r.icon} size={20} color={colors.text} />
                </View>
              ) : (
                <Cover uri={r.cover} size={36} />
              )}
              <View style={styles.info}>
                <Text style={styles.title} numberOfLines={1}>{r.title}</Text>
                {r.sub ? <Text style={styles.sub} numberOfLines={1}>{r.sub}</Text> : null}
              </View>
            </Pressable>
          ))}
          {debounced.length > 1 && !found.length && !isFetching ? (
            <Text style={styles.note}>
              {isError ? t("Couldn't complete the action") : t('No results for “{q}”', { q: debounced })}
            </Text>
          ) : null}
        </ScrollView>
        <Text style={styles.note}>{t('Enter to play · Shift+Enter to add to the queue · Esc to close')}</Text>
      </View>
    </View>,
    document.body,
  );
}

const styles = themed((colors) => ({
  layer: { position: 'fixed' as 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 60, alignItems: 'center', paddingTop: 60, paddingHorizontal: spacing.md },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  box: { width: '100%', maxWidth: 520, borderRadius: radius.lg, backgroundColor: colors.surface, overflow: 'hidden', boxShadow: '0px 12px 32px rgba(0, 0, 0, 0.5)' },
  input: { color: colors.text, fontSize: fontSize.lg, padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.highlight, outlineWidth: 0 },
  list: { maxHeight: 420 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs + 2 },
  selected: { backgroundColor: colors.highlight },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  info: { flex: 1 },
  title: { color: colors.text, fontSize: fontSize.sm },
  sub: { color: colors.textSecondary, fontSize: fontSize.xs },
  note: { color: colors.textMuted, fontSize: fontSize.xs, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
}));
