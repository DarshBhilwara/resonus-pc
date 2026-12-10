/**
 * Volume for the desktop window. Phones have buttons for it; a window does not.
 *
 * A speaker button sits in the mini player and in the full player's header; it
 * opens a small slider that closes by itself. Nothing is drawn while it is
 * closed, so it covers nothing. It sets the same volume as the arrow keys and
 * MPRIS (`setVolume`), on top of which the app applies ReplayGain.
 */
import Slider from '@react-native-community/slider';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { create } from 'zustand';

import Icon from '@/components/Icon';
import { usePlayerStore } from '@/store/player';
import { fontSize, spacing } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

/** Seconds of no touching after which the slider closes. */
const CLOSE_AFTER_MS = 4000;

const useOpen = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

function useEnabled(): boolean {
  return useDesktopSettings((d) => d.settings.showVolume) && isDesktop;
}

/** The speaker button. `color` is the ink of whatever it sits in. */
export function DesktopVolumeButton({ color, size = 22 }: { color: string; size?: number }) {
  const enabled = useEnabled();
  const volume = usePlayerStore((s) => s.volume);
  const open = useOpen((s) => s.open);
  const setOpen = useOpen((s) => s.set);
  if (!enabled) return null;
  const icon = volume === 0 ? 'volume-mute-outline' : volume < 0.5 ? 'volume-medium-outline' : 'volume-high-outline';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Volume"
      hitSlop={8}
      onPress={(e) => {
        // Inside the mini player, which opens the player when pressed.
        e.stopPropagation();
        setOpen(!open);
      }}
    >
      <Icon name={icon} size={size} color={color} />
    </Pressable>
  );
}

/**
 * The slider itself, drawn over the app by GlobalMiniPlayer. `bottom` or `top`
 * places it by the button that opened it.
 */
export function DesktopVolumePopover({ top, bottom }: { top?: number; bottom?: number }) {
  const enabled = useEnabled();
  const open = useOpen((s) => s.open);
  const setOpen = useOpen((s) => s.set);
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);

  // Closes itself, and starts counting again at every change.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setOpen(false), CLOSE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [open, volume, setOpen]);

  if (!enabled || !open) return null;
  return (
    <>
      {/* A press anywhere else closes it. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} />
      <View style={[styles.pill, { top, bottom }]}>
        <Pressable hitSlop={8} onPress={() => setVolume(volume === 0 ? 0.3 : 0)}>
          <Icon name={volume === 0 ? 'volume-mute-outline' : 'volume-high-outline'} size={18} color="#fff" />
        </Pressable>
        <Slider
          style={styles.slider}
          minimumValue={0}
          maximumValue={1}
          step={0.01}
          value={volume}
          onValueChange={setVolume}
          minimumTrackTintColor="#fff"
          maximumTrackTintColor="rgba(255,255,255,0.3)"
          thumbTintColor="#fff"
        />
        <Text style={styles.percent}>{Math.round(volume * 100)}</Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute',
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(20,20,20,0.92)',
  },
  slider: { width: 140, height: 28 },
  percent: { width: 26, textAlign: 'right', color: '#fff', fontSize: fontSize.sm },
});
