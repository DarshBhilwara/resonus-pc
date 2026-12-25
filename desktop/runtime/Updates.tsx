/** Settings for updates: whether to look, and which version to run. */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { SwitchList, settingsStyles } from '@/components/SettingsUI';
import { useT } from '@/i18n';
import { colors, fontSize, spacing, themed } from '@/theme';

import { useDesktopSettings } from './settings';
import { installVersion, loadVersions, newer, useUpdate, type Version } from './UpdateBar';

export function UpdateSettings() {
  const t = useT();
  const s = useDesktopSettings((d) => d.settings);
  const set = useDesktopSettings((d) => d.set);
  const info = useUpdate((u) => u.info);
  const [status, setStatus] = useState('');
  const [sure, setSure] = useState<number | null>(null);

  const check = () => {
    setStatus(t('Checking…'));
    loadVersions(s.updateToken)
      .then((i) =>
        setStatus(
          i.current == null
            ? t('This build does not update by itself')
            : newer(i)
              ? t('Version {version} is out', { version: newer(i)!.app })
              : t('You are up to date'),
        ),
      )
      .catch((e) => setStatus(String(e)));
  };

  const install = (v: Version) => {
    if (sure !== v.build) return setSure(v.build);
    setSure(null);
    setStatus(t('Updating…'));
    // Going back while checking stays on would offer the newest again at once.
    if (info?.current != null && v.build < info.current) set({ updateCheck: false });
    installVersion(s.updateToken, v.assetId).catch((e) => setStatus(String(e)));
  };

  return (
    <>
      <SwitchList
        options={[
          {
            label: t('Update automatically'),
            description: t('Off, the app stays on this version until you pick another.'),
            value: s.updateCheck,
            onChange: (v) => set({ updateCheck: v }),
          },
        ]}
      />
      <Pressable accessibilityRole="button" onPress={check}>
        <Text style={styles.link}>{t('Look for versions')}</Text>
      </Pressable>
      {status ? <Text style={settingsStyles.sectionDescription}>{status}</Text> : null}
      {info ? (
        <View style={styles.list}>
          {info.versions.length === 0 ? (
            <Text style={styles.sub}>{t('Nothing to show yet')}</Text>
          ) : null}
          {info.versions.slice(0, 10).map((v) => (
            <View key={v.build} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>
                  {v.app}
                  {v.build === info.current ? ` · ${t('this one')}` : ''}
                </Text>
                <Text style={styles.sub}>{v.date}</Text>
              </View>
              {v.build !== info.current && info.canInstall ? (
                <Pressable accessibilityRole="button" onPress={() => install(v)}>
                  <Text style={styles.action}>{sure === v.build ? t('Sure? Restart') : t('Install')}</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = themed((colors) => ({
  list: { marginHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  label: { color: colors.text, fontSize: fontSize.sm },
  sub: { color: colors.textSecondary, fontSize: fontSize.xs },
  action: { color: colors.text, fontSize: fontSize.sm, fontWeight: '500' },
  link: { color: colors.accent, fontSize: fontSize.sm, marginHorizontal: spacing.lg, paddingVertical: spacing.sm },
}));
