/** Settings for the global hotkeys: each one can be rebound or turned off. */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { SwitchList, settingsStyles } from '@/components/SettingsUI';
import { useT } from '@/i18n';
import { colors, fontSize, radius, spacing, themed } from '@/theme';

import { comboOf } from './keys';
import { useDesktopSettings } from './settings';

type Status = { backend: 'kde' | 'x11' | 'none' | ''; taken: string[] };

export function HotkeySettings() {
  const t = useT();
  const on = useDesktopSettings((d) => d.settings.globalHotkeys);
  const keys = useDesktopSettings((d) => d.settings.hotkeys);
  const set = useDesktopSettings((d) => d.set);
  const [status, setStatus] = useState<Status>({ backend: '', taken: [] });
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState<string | null>(null);

  useEffect(() => {
    void invoke<Status>('hotkeys_status').then(setStatus);
    void invoke<Record<string, string>>('hotkeys_defaults').then(setDefaults);
    const off = listen<Status>('hotkeys-status', (e) => setStatus(e.payload));
    return () => void off.then((f) => f());
  }, []);

  useEffect(() => {
    if (!recording) return;
    // The window's own shortcuts stay out of the way meanwhile.
    document.body.dataset.recording = '1';
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setRecording(null);
      const combo = comboOf(e);
      if (!combo) return;
      // One combination, one action.
      const next = Object.fromEntries(Object.entries(keys).map(([a, k]) => [a, k === combo ? '' : k]));
      set({ hotkeys: { ...next, [recording]: combo } });
      setRecording(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      delete document.body.dataset.recording;
      window.removeEventListener('keydown', onKey, true);
    };
  }, [recording, keys, set]);

  const names: [string, string][] = [
    ['toggle', t('Play / pause')],
    ['next', t('Next')],
    ['previous', t('Previous')],
    ['volumeUp', t('Volume up')],
    ['volumeDown', t('Volume down')],
    ['favorite', t('Favorite::quick action')],
    ['showWindow', t('Show / hide window')],
    ['miniWindow', t('Mini window')],
  ];

  const small = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={4}>
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );

  return (
    <>
      <Text style={settingsStyles.sectionDescription}>
        {t('These work from any window, a game included.')}
      </Text>
      <SwitchList
        options={[{ label: t('Global hotkeys'), value: on, onChange: (v) => set({ globalHotkeys: v }) }]}
      />
      {on && status.backend === 'none' ? (
        <Text style={settingsStyles.sectionDescription}>
          {t('This desktop does not let apps take global keys. KDE Plasma and X11 do.')}
        </Text>
      ) : null}
      {on ? (
        <View style={styles.list}>
          {names.map(([action, label]) => (
            <View key={action} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label} numberOfLines={1}>{label}</Text>
                {status.taken.includes(action) ? (
                  <Text style={styles.warn}>{t('Another program already uses these keys')}</Text>
                ) : null}
              </View>
              <Text style={styles.keys}>
                {recording === action ? t('Press the keys…') : keys[action] || t('Off')}
              </Text>
              {small(recording === action ? t('Cancel') : t('Change'), () =>
                setRecording(recording === action ? null : action),
              )}
              {keys[action]
                ? small(t('Turn off'), () => set({ hotkeys: { ...keys, [action]: '' } }))
                : small(t('Reset'), () => set({ hotkeys: { ...keys, [action]: defaults[action] ?? '' } }))}
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = themed((colors) => ({
  list: { marginHorizontal: spacing.lg, marginTop: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  label: { color: colors.text, fontSize: fontSize.sm },
  warn: { color: colors.danger, fontSize: fontSize.xs },
  keys: { color: colors.textSecondary, fontSize: fontSize.sm, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.md, backgroundColor: colors.surfaceHighlight },
  action: { color: colors.text, fontSize: fontSize.sm, fontWeight: '500' },
}));
