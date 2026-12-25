/**
 * Updates by themselves. The AppImage fetches a newer version shortly after
 * start, and a few times a day while it stays open, and puts it in its own place;
 * the bar then offers to restart, and otherwise it is what opens next time.
 * Installed with Nix, which updates it, the bar only says there is one.
 */
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { create } from 'zustand';

import { useT } from '@/i18n';
import { fontSize, spacing, themed, useTheme } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

export type Version = {
  build: number;
  date: string;
  app: string;
  assetId: number;
  size: number;
};

export type Versions = { current: number | null; name: string; versions: Version[]; canInstall: boolean; nix: boolean };

/** The last look's result, shared with the settings screen. */
export const useUpdate = create<{
  info: Versions | null;
  /** The version already in place, waiting for a restart. */
  placed: string | null;
}>(() => ({ info: null, placed: null }));

export async function loadVersions(token: string): Promise<Versions> {
  const info = await invoke<Versions>('updater_versions', { token });
  useUpdate.setState({ info });
  return info;
}

export function installVersion(token: string, assetId: number, start = true) {
  return invoke('updater_install', { token, assetId, start });
}

const EVERY_MS = 6 * 60 * 60_000;

/** Looks, and puts a newer version in place if this copy can. */
async function update(token: string) {
  if (useUpdate.getState().placed) return;
  const info = await loadVersions(token);
  const next = newer(info);
  if (!next || !info.canInstall) return;
  await installVersion(token, next.assetId, false);
  useUpdate.setState({ placed: next.app });
}

/** The newest one, when it is newer than this. */
export function newer(info: Versions | null): Version | undefined {
  const top = info?.versions[0];
  return info?.current != null && top && top.build > info.current ? top : undefined;
}

export function UpdateBar() {
  useTheme();
  const t = useT();
  const info = useUpdate((s) => s.info);
  const placed = useUpdate((s) => s.placed);
  const { updateCheck, updateToken } = useDesktopSettings((d) => d.settings);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState('');

  // A little after start, so it does not compete with the first load.
  useEffect(() => {
    if (!isDesktop || !updateCheck) return;
    // Offline, or GitHub not answering: the next look is soon enough.
    const look = () => void update(updateToken).catch(() => {});
    const first = setTimeout(look, 20_000);
    const again = setInterval(look, EVERY_MS);
    return () => {
      clearTimeout(first);
      clearInterval(again);
    };
  }, [updateCheck, updateToken]);

  const waiting = info && !info.canInstall ? newer(info)?.app : undefined;
  const version = placed ?? waiting;
  if (!isDesktop || !updateCheck || !version || hidden === version) return null;
  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={1}>
        {error ||
          (placed
            ? t('Updated to {version}', { version })
            : info?.nix
              ? t('Version {version} is out. Nix installs it with your next update.', { version })
              : t('Version {version} is out', { version }))}
      </Text>
      {placed ? (
        <Pressable accessibilityRole="button" onPress={() => void invoke('updater_restart').catch((e) => setError(String(e)))}>
          <Text style={styles.action}>{t('Restart')}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => setHidden(version)}>
        <Text style={styles.later}>{t('Later')}</Text>
      </Pressable>
    </View>
  );
}

const styles = themed((colors) => ({
  bar: {
    position: 'absolute',
    top: spacing.md,
    alignSelf: 'center',
    maxWidth: '92%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 10,
    backgroundColor: colors.surfaceHighlight,
    boxShadow: '0px 8px 24px rgba(0, 0, 0, 0.45)',
  },
  text: { flexShrink: 1, color: colors.text, fontSize: fontSize.sm },
  action: { color: colors.accent, fontWeight: '700', fontSize: fontSize.sm },
  later: { color: colors.textSecondary, fontSize: fontSize.sm },
}));
