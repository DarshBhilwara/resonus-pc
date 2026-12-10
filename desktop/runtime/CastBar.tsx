/**
 * "Playing from your phone": what the phone is casting to this computer.
 *
 * Drawn over the app by GlobalMiniPlayer, just above the mini player. The
 * state comes from the renderer (src-tauri/src/renderer.rs) once a second.
 * Starting music here takes over: the cast stops, as with Spotify Connect.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import Icon from '@/components/Icon';
import { fontSize, spacing } from '@/theme';

import { isDesktop } from './settings';

type Cast = {
  active: boolean;
  title?: string;
  artist?: string;
  cover?: string;
  playing?: boolean;
  position?: number;
  duration?: number;
};

function usePlayerStore<T>(select: (s: import('@/store/player').PlayerState) => T): T {
  return (require('@/store/player') as typeof import('@/store/player')).usePlayerStore(select);
}

const cmd = (c: string) => void invoke('renderer_cmd', { cmd: c });

export function CastBar({ bottom }: { bottom: number }) {
  const [cast, setCast] = useState<Cast>({ active: false });
  const appPlaying = usePlayerStore((s) => s.isPlaying);

  useEffect(() => {
    if (!isDesktop) return;
    const off = listen<Cast>('cast-state', (e) => setCast(e.payload));
    return () => void off.then((f) => f());
  }, []);

  // Music started here takes over.
  useEffect(() => {
    if (appPlaying && cast.active) cmd('stop');
  }, [appPlaying, cast.active]);

  if (!isDesktop || !cast.active) return null;
  const progress = cast.duration ? Math.min(1, (cast.position ?? 0) / cast.duration) : 0;
  return (
    <View style={[styles.bar, { bottom }]}>
      {cast.cover ? <Image source={{ uri: cast.cover }} style={styles.cover} /> : <View style={styles.cover} />}
      <View style={styles.text}>
        <Text style={styles.label}>PLAYING FROM YOUR PHONE</Text>
        <Text style={styles.title} numberOfLines={1}>
          {cast.title || 'Unknown'}
          {cast.artist ? ` · ${cast.artist}` : ''}
        </Text>
      </View>
      <Pressable hitSlop={8} onPress={() => cmd(cast.playing ? 'pause' : 'play')}>
        <Icon name={cast.playing ? 'pause' : 'play'} size={24} color="#fff" />
      </Pressable>
      <Pressable hitSlop={8} onPress={() => cmd('stop')}>
        <Icon name="close" size={22} color="#fff" />
      </Pressable>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: spacing.sm,
    right: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: 'rgba(40,30,70,0.96)',
    overflow: 'hidden',
  },
  cover: { width: 40, height: 40, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.1)' },
  text: { flex: 1 },
  label: { color: 'rgba(255,255,255,0.6)', fontSize: 10, letterSpacing: 1 },
  title: { color: '#fff', fontSize: fontSize.sm },
  track: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.15)' },
  fill: { height: 2, backgroundColor: '#fff' },
});
