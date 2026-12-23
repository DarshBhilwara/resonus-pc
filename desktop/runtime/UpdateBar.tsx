/**
 * "An update is ready": a small bar at the top of the window, shown when the
 * check at start (or the one in Settings › Desktop) finds a newer build.
 */
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { create } from 'zustand';

import { fontSize, spacing } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

export type Version = {
  build: number;
  date: string;
  app: string;
  assetId: number;
  size: number;
  /** Has the version picker itself, so it can change back again. */
  canSwitch: boolean;
};

export type Versions = { current: number | null; versions: Version[]; canInstall: boolean };

/** The last look's result, shared with the settings screen. */
export const useUpdate = create<{ info: Versions | null }>(() => ({ info: null }));

export async function loadVersions(token: string): Promise<Versions> {
  const info = await invoke<Versions>('updater_versions', { token });
  useUpdate.setState({ info });
  return info;
}

export function installVersion(token: string, assetId: number) {
  return invoke('updater_install', { token, assetId });
}

/** The newest one, when it is newer than this. */
export function newer(info: Versions | null): Version | undefined {
  const top = info?.versions[0];
  return info?.current != null && top && top.build > info.current ? top : undefined;
}

export function UpdateBar() {
  const info = useUpdate((s) => s.info);
  const { updateCheck, updateToken } = useDesktopSettings((d) => d.settings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);

  // Once, a little after start, so it does not compete with the first load.
  useEffect(() => {
    if (!isDesktop || !updateCheck) return;
    const timer = setTimeout(() => void loadVersions(updateToken).catch(() => {}), 20_000);
    return () => clearTimeout(timer);
  }, [updateCheck, updateToken]);

  const next = newer(info);
  if (!isDesktop || !updateCheck || hidden || !next || !info?.canInstall) return null;
  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={1}>
        {error || (busy ? 'Updating…' : 'A new version of Resonus Desktop is ready')}
      </Text>
      {!busy && (
        <Pressable
          onPress={() => {
            setBusy(true);
            setError('');
            installVersion(updateToken, next.assetId).catch((e) => {
              setBusy(false);
              setError(String(e));
            });
          }}
        >
          <Text style={styles.action}>Install</Text>
        </Pressable>
      )}
      {!busy && (
        <Pressable onPress={() => setHidden(true)}>
          <Text style={styles.later}>Later</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: spacing.xs,
    left: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 10,
    backgroundColor: 'rgba(29,185,84,0.95)',
  },
  text: { flex: 1, color: '#000', fontSize: fontSize.sm },
  action: { color: '#000', fontWeight: '700', fontSize: fontSize.sm },
  later: { color: 'rgba(0,0,0,0.6)', fontSize: fontSize.sm },
});
