/** Under the search results: find what you do not have and put it on your server. */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import Icon from '@/components/Icon';
import { useT } from '@/i18n';
import { formatDuration } from '@/lib/format';
import { type Candidate, getSong, searchMissing } from '@/lib/getMusic';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';
import { fontSize, spacing, useTheme } from '@/theme';

type State = 'busy' | 'done' | 'failed';

export function GetMusic({ query }: { query: string }) {
  const colors = useTheme();
  const t = useT();
  const on = useSettings((s) => s.getMusic && s.helperUrl.trim().length > 0);
  const toast = useToast((s) => s.show);
  const [asked, setAsked] = useState('');
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [problem, setProblem] = useState('');
  const [states, setStates] = useState<Record<string, State>>({});
  if (!on || query.length < 2) return null;

  const search = async () => {
    setAsked(query);
    setResults(null);
    setProblem('');
    try {
      setResults(await searchMissing(query));
    } catch (e) {
      setProblem(
        (e as Error).message === '401'
          ? t("The download helper didn't accept your login.")
          : t("Couldn't reach the download helper."),
      );
    }
  };

  const get = async (c: Candidate) => {
    setStates((s) => ({ ...s, [c.id]: 'busy' }));
    const ok = await getSong(c.id).catch(() => false);
    setStates((s) => ({ ...s, [c.id]: ok ? 'done' : 'failed' }));
    toast(ok ? t('“{name}” is on your server.', { name: c.name }) : t("Couldn't get “{name}”. Try another result.", { name: c.name }));
  };

  // An answer for what is no longer typed is not shown.
  const current = asked === query;
  const searching = current && !results && !problem;
  return (
    <View style={styles.box}>
      <Pressable accessibilityRole="button" disabled={searching} onPress={() => void search()} style={styles.row}>
        {searching ? <ActivityIndicator color={colors.accent} /> : <Icon name="cloud-download-outline" size={22} color={colors.accent} />}
        <Text style={[styles.title, styles.grow, { color: colors.text }]} numberOfLines={2}>
          {searching ? t('Searching for “{q}”…', { q: query }) : t('Get “{q}” from Soulseek', { q: query })}
        </Text>
      </Pressable>
      {current && problem ? <Text style={[styles.sub, { color: colors.textSecondary }]}>{problem}</Text> : null}
      {current && results?.length === 0 ? (
        <Text style={[styles.sub, { color: colors.textSecondary }]}>{t('Nothing found. Try the artist and the title.')}</Text>
      ) : null}
      {current
        ? results?.map((c) => (
            <View key={c.id} style={styles.row}>
              <View style={styles.grow}>
                <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                  {c.name}
                </Text>
                <Text style={[styles.sub, { color: colors.textSecondary }]} numberOfLines={1}>
                  {[c.ext.toUpperCase() + (c.ext !== 'flac' && c.bitRate ? ` ${c.bitRate}` : ''), c.length ? formatDuration(c.length) : null, c.folder]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              {states[c.id] === 'busy' ? (
                <ActivityIndicator color={colors.accent} />
              ) : states[c.id] === 'done' ? (
                <Icon name="checkmark" size={22} color={colors.accent} />
              ) : (
                <Pressable accessibilityRole="button" accessibilityLabel={t('Download')} hitSlop={10} onPress={() => void get(c)}>
                  <Icon name="download-outline" size={22} color={states[c.id] === 'failed' ? colors.textMuted : colors.text} />
                </Pressable>
              )}
            </View>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  grow: { flex: 1 },
  title: { fontSize: fontSize.sm },
  sub: { fontSize: fontSize.xs },
});
