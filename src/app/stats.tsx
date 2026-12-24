/** Listening stats: the top songs and artists of a month or a year. */
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { COVER, coverArtUrl } from '@/api/data';
import { Cover } from '@/components/Cover';
import { EmptyState } from '@/components/EmptyState';
import Icon from '@/components/Icon';
import { SettingsPage } from '@/components/SettingsUI';
import { useListPadding } from '@/hooks/useScreenSize';
import { useScreenBottomPadding } from '@/hooks/useScreenBottomPadding';
import { useT } from '@/i18n';
import { others } from '@/lib/sync';
import { useSettings } from '@/store/settings';
import { colors, fontSize, radius, spacing, themed, useTheme } from '@/theme';

import { months, readMonth } from '../../desktop/runtime/stats';
import { summarise } from '../../desktop/runtime/statsSum';

export default function StatsScreen() {
  useTheme();
  const t = useT();
  const lang = useSettings((s) => s.language);
  const pad = useListPadding(spacing.lg);
  const bottom = useScreenBottomPadding();
  const [byYear, setByYear] = useState(false);
  const elsewhere = others().map((d) => d.stats ?? {});
  const all = [...new Set([...months(), ...elsewhere.flatMap((s) => Object.keys(s))])].sort();
  // Newest first.
  const periods = [...new Set(all.map((m) => (byYear ? m.slice(0, 4) : m)))].reverse();
  const [back, setBack] = useState(0);
  const at = Math.min(back, Math.max(0, periods.length - 1));
  const period = periods[at];
  const stats = summarise(
    all
      .filter((m) => period && m.startsWith(period))
      .flatMap((m) => [readMonth(m), ...elsewhere.map((s) => s[m] ?? {})]),
  );
  const name = !period
    ? ''
    : byYear
      ? period
      : new Date(Number(period.slice(0, 4)), Number(period.slice(5)) - 1, 1).toLocaleDateString(lang, {
          month: 'long',
          year: 'numeric',
        });
  const minutes = Math.round(stats.sec / 60);

  const arrow = (icon: 'chevron-back' | 'chevron-forward', label: string, to: number) => {
    const off = to < 0 || to >= periods.length;
    return (
      <Pressable hitSlop={8} disabled={off} accessibilityRole="button" accessibilityLabel={label} onPress={() => setBack(to)}>
        <Icon name={icon} size={22} color={off ? colors.textMuted : colors.text} />
      </Pressable>
    );
  };

  return (
    <SettingsPage title={t('Listening stats')}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottom }}>
        <View style={styles.chips}>
          {[false, true].map((year) => (
            <Pressable
              key={String(year)}
              accessibilityRole="radio"
              accessibilityState={{ checked: byYear === year }}
              style={[styles.chip, byYear === year && { backgroundColor: colors.accent }]}
              onPress={() => {
                setByYear(year);
                setBack(0);
              }}
            >
              <Text style={[styles.chipText, byYear === year && { color: colors.onAccent }]}>
                {year ? t('Year') : t('Month')}
              </Text>
            </Pressable>
          ))}
        </View>

        {!period ? (
          <EmptyState icon="stats-chart-outline" title={t('Nothing to show yet')} subtitle={t('Listen to some music and come back.')} />
        ) : (
          <>
            <View style={styles.period}>
              {arrow('chevron-back', t('Earlier'), at + 1)}
              <Text style={styles.periodName}>{name}</Text>
              {arrow('chevron-forward', t('Later'), at - 1)}
            </View>
            <Text style={styles.total}>
              {t('{plays} listens, {minutes} minutes', { plays: stats.plays, minutes })}
            </Text>

            <Text style={styles.heading}>{t('Top songs')}</Text>
            {stats.songs.map((s, i) => (
              <View key={s.id} style={styles.row}>
                <Text style={styles.rank}>{i + 1}</Text>
                <Cover uri={s.coverArt ? coverArtUrl(s.coverArt, COVER.thumb) : undefined} size={44} />
                <View style={styles.info}>
                  <Text style={styles.title} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.sub} numberOfLines={1}>{s.artist}</Text>
                </View>
                <Text style={styles.sub}>{s.plays}×</Text>
              </View>
            ))}

            <Text style={styles.heading}>{t('Top artists')}</Text>
            {stats.artists.map((a, i) => (
              <View key={a.name} style={styles.row}>
                <Text style={styles.rank}>{i + 1}</Text>
                <View style={styles.info}>
                  <Text style={styles.title} numberOfLines={1}>{a.name}</Text>
                </View>
                <Text style={styles.sub}>{a.plays}×</Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </SettingsPage>
  );
}

const styles = themed((colors) => ({
  chips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  chip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.surfaceHighlight },
  chipText: { color: colors.text, fontSize: fontSize.sm },
  period: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.lg },
  periodName: { color: colors.text, fontSize: fontSize.lg, fontWeight: '500' },
  total: { color: colors.textSecondary, fontSize: fontSize.sm, textAlign: 'center', marginTop: spacing.xs },
  heading: { color: colors.text, fontSize: fontSize.md, fontWeight: '500', marginTop: spacing.xl, marginBottom: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs },
  rank: { width: 22, textAlign: 'right', color: colors.textSecondary, fontSize: fontSize.sm },
  info: { flex: 1 },
  title: { color: colors.text, fontSize: fontSize.md },
  sub: { color: colors.textSecondary, fontSize: fontSize.xs },
}));
