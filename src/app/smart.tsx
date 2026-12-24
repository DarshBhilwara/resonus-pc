/** Smart playlists: a list of songs that follows rules. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';

import { addSongsToPlaylist, createPlaylist, getSongList, type Song } from '@/api/data';
import Icon from '@/components/Icon';
import { SettingsPage } from '@/components/SettingsUI';
import { useListPadding } from '@/hooks/useScreenSize';
import { useScreenBottomPadding } from '@/hooks/useScreenBottomPadding';
import { songsLabel, useT } from '@/i18n';
import { queryClient } from '@/lib/query';
import { SMART_AT_KEY, SMART_KEY } from '@/lib/sync';
import { usePlayerStore } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';
import { colors, fontSize, radius, spacing, themed, useTheme } from '@/theme';

import * as kv from '../../desktop/runtime/kv';
import { pick, type Rules } from '../../desktop/runtime/smartRules';

type Saved = { id: string; name: string; rules: Rules };

const KEY = SMART_KEY;
const PAGE = 500;
/** As far as the library is read: the same ceiling as Wrapped's. */
const MAX_SONGS = 60_000;

const STARTERS: Saved[] = [
  { id: 'forgotten', name: 'Not played in 3 months', rules: { notPlayedMonths: 3, order: 'random', limit: 50 } },
  { id: 'new', name: 'Added in the last 30 days', rules: { addedDays: 30, order: 'newest', limit: 100 } },
  { id: 'most', name: 'Most played', rules: { minPlays: 1, order: 'most', limit: 50 } },
];

function load(): Saved[] {
  try {
    const raw = kv.read(KEY);
    return raw ? (JSON.parse(raw) as Saved[]) : STARTERS;
  } catch {
    return STARTERS;
  }
}

async function allSongs(): Promise<Song[]> {
  const out: Song[] = [];
  for (let offset = 0; offset < MAX_SONGS; offset += PAGE) {
    const page = await getSongList('server', PAGE, offset);
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

export default function SmartScreen() {
  useTheme();
  const t = useT();
  const lang = useSettings((s) => s.language);
  const pad = useListPadding(spacing.lg);
  const bottom = useScreenBottomPadding();
  const toast = useToast((s) => s.show);
  const [lists, setLists] = useState(load);
  const [editing, setEditing] = useState<Saved | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const save = (next: Saved[]) => {
    setLists(next);
    kv.write(KEY, JSON.stringify(next));
    kv.write(SMART_AT_KEY, String(Date.now()));
  };

  const run = async (list: Saved, then: (songs: Song[]) => Promise<void> | void) => {
    setBusy(list.id);
    try {
      const songs = pick(await allSongs(), list.rules);
      if (songs.length === 0) toast(t('No song fits these rules'));
      else await then(songs);
    } catch {
      toast(t("Couldn't complete the action"));
    }
    setBusy(null);
  };

  const play = (list: Saved) =>
    run(list, (songs) => void usePlayerStore.getState().playQueue(songs, 0, t(list.name)));

  const toPlaylist = (list: Saved) =>
    run(list, async (songs) => {
      const id = await createPlaylist(t(list.name));
      await addSongsToPlaylist(id, songs);
      void queryClient.invalidateQueries({ queryKey: ['playlists'] });
      toast(t('Saved as a playlist with {songs}', { songs: songsLabel(songs.length, lang) }), {
        label: t('Open'),
        run: () => router.push(`/playlist/${id}`),
      });
    });

  if (editing) {
    return (
      <Editor
        list={editing}
        onCancel={() => setEditing(null)}
        onSave={(list) => {
          save(lists.some((l) => l.id === list.id) ? lists.map((l) => (l.id === list.id ? list : l)) : [...lists, list]);
          setEditing(null);
        }}
        onDelete={
          lists.some((l) => l.id === editing.id)
            ? () => {
                save(lists.filter((l) => l.id !== editing.id));
                setEditing(null);
              }
            : undefined
        }
      />
    );
  }

  const action = (icon: keyof typeof Icon.glyphMap, label: string, onPress: () => void) => (
    <Pressable hitSlop={6} disabled={!!busy} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      <Icon name={icon} size={22} color={busy ? colors.textMuted : colors.text} />
    </Pressable>
  );

  return (
    <SettingsPage title={t('Smart playlists')}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottom }}>
        {lists.map((list) => (
          <View key={list.id} style={styles.row}>
            <Pressable style={styles.info} onPress={() => play(list)} disabled={!!busy}>
              <Text style={styles.title} numberOfLines={1}>{t(list.name)}</Text>
              <Text style={styles.sub}>{busy === list.id ? t('Looking through your music…') : t('Up to {count} songs', { count: list.rules.limit })}</Text>
            </Pressable>
            {action('play', t('Play'), () => play(list))}
            {action('add', t('Save as a playlist'), () => toPlaylist(list))}
            {action('create-outline', t('Edit'), () => setEditing(list))}
          </View>
        ))}
        <Pressable
          style={styles.add}
          accessibilityRole="button"
          onPress={() => setEditing({ id: String(Date.now()), name: '', rules: { order: 'random', limit: 50 } })}
        >
          <Text style={styles.addText}>{t('New smart playlist')}</Text>
        </Pressable>
      </ScrollView>
    </SettingsPage>
  );
}

function Editor({
  list,
  onSave,
  onCancel,
  onDelete,
}: {
  list: Saved;
  onSave: (l: Saved) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const t = useT();
  const pad = useListPadding(spacing.lg);
  const bottom = useScreenBottomPadding();
  const [name, setName] = useState(list.name);
  const [r, setRules] = useState(list.rules);
  const set = (patch: Partial<Rules>) => setRules({ ...r, ...patch });

  const number = (label: string, key: 'notPlayedMonths' | 'minPlays' | 'addedDays' | 'minRating' | 'yearFrom' | 'yearTo' | 'limit') => (
    <View style={styles.field}>
      <Text style={styles.title}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={styles.number}
        value={r[key] ? String(r[key]) : ''}
        placeholder="–"
        placeholderTextColor={colors.textMuted}
        onChangeText={(v) => set({ [key]: Number(v.replace(/\D/g, '').slice(0, 5)) || 0 })}
      />
    </View>
  );
  const toggle = (label: string, key: 'neverPlayed' | 'favorite') => (
    <View style={styles.field}>
      <Text style={styles.title}>{label}</Text>
      <Switch
        value={!!r[key]}
        onValueChange={(v) => set({ [key]: v })}
        trackColor={{ false: colors.control, true: colors.accent }}
        thumbColor={colors.knob}
      />
    </View>
  );
  const orders: [Rules['order'], string][] = [
    ['random', t('Random')],
    ['most', t('Most played')],
    ['oldest', t('Longest ago')],
    ['newest', t('Newest')],
  ];

  return (
    <SettingsPage title={t('Smart playlist')}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottom }}>
        <TextInput
          style={styles.name}
          value={name}
          onChangeText={setName}
          placeholder={t('Name')}
          placeholderTextColor={colors.textMuted}
        />
        <Text style={styles.sub}>{t('Leave a box empty to ignore that rule.')}</Text>
        {number(t('Not played for (months)'), 'notPlayedMonths')}
        {toggle(t('Never played'), 'neverPlayed')}
        {number(t('Played at least (times)'), 'minPlays')}
        {number(t('Added in the last (days)'), 'addedDays')}
        {toggle(t('Favorites only'), 'favorite')}
        {number(t('Rated at least (stars)'), 'minRating')}
        <View style={styles.field}>
          <Text style={styles.title}>{t('Genre contains')}</Text>
          <TextInput
            accessibilityLabel={t('Genre contains')}
            style={[styles.number, { width: 140 }]}
            value={r.genre ?? ''}
            onChangeText={(genre) => set({ genre })}
          />
        </View>
        {number(t('From year'), 'yearFrom')}
        {number(t('To year'), 'yearTo')}
        {number(t('How many songs'), 'limit')}
        <View style={styles.chips}>
          {orders.map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: r.order === value }}
              style={[styles.chip, r.order === value && { backgroundColor: colors.accent }]}
              onPress={() => set({ order: value })}
            >
              <Text style={[styles.chipText, r.order === value && { color: colors.onAccent }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.buttons}>
          {onDelete ? (
            <Pressable accessibilityRole="button" onPress={onDelete}>
              <Text style={[styles.addText, { color: colors.danger }]}>{t('Delete')}</Text>
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }} />
          <Pressable accessibilityRole="button" onPress={onCancel}>
            <Text style={styles.addText}>{t('Cancel')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={styles.primary}
            onPress={() => onSave({ ...list, name: name.trim() || t('Smart playlist'), rules: r })}
          >
            <Text style={[styles.addText, { color: colors.onAccent }]}>{t('Save')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SettingsPage>
  );
}

const styles = themed((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, paddingVertical: spacing.md },
  info: { flex: 1 },
  title: { color: colors.text, fontSize: fontSize.md },
  sub: { color: colors.textSecondary, fontSize: fontSize.xs, marginTop: 2 },
  add: { alignSelf: 'flex-start', marginTop: spacing.md, paddingVertical: spacing.sm },
  addText: { color: colors.text, fontSize: fontSize.md, fontWeight: '500' },
  field: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
  number: { width: 70, textAlign: 'right', color: colors.text, fontSize: fontSize.md, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.md, backgroundColor: colors.surfaceHighlight },
  name: { color: colors.text, fontSize: fontSize.lg, padding: spacing.md, marginVertical: spacing.sm, borderRadius: radius.md, backgroundColor: colors.surfaceHighlight },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceHighlight },
  chipText: { color: colors.text, fontSize: fontSize.sm },
  buttons: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.xl },
  primary: { paddingHorizontal: spacing.xl, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.accent },
}));
