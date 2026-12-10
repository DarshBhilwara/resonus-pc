/**
 * A small volume control in the bottom-right corner. Phones have buttons for
 * this; a desktop window does not.
 *
 * Always there, over the full player too (GlobalMiniPlayer places it, above the
 * mini player when that is showing). It is the same
 * volume the arrow keys and MPRIS change (`setVolume`), on top of which the
 * app applies ReplayGain.
 */
import Slider from '@react-native-community/slider';
import { Pressable, Text, View } from 'react-native';

import Icon from '@/components/Icon';
import { usePlayerStore } from '@/store/player';
import { colors, fontSize, spacing, themed, useTheme } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

export function DesktopVolume({ bottom }: { bottom: number }) {
  useTheme();
  const show = useDesktopSettings((d) => d.settings.showVolume);
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);
  if (!isDesktop || !show) return null;

  const icon = volume === 0 ? 'volume-mute-outline' : volume < 0.5 ? 'volume-medium-outline' : 'volume-high-outline';
  return (
    <View style={[styles.bar, { bottom }]} pointerEvents="box-none">
      {/* Mute and back, to where it was. */}
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => setVolume(volume === 0 ? 0.3 : 0)}
      >
        <Icon name={icon} size={18} color={colors.text} />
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
  );
}

const styles = themed(() => ({
  // A small pill, see-through enough for what is under it to show and dark
  // enough to read over any cover.
  bar: {
    position: 'absolute',
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  slider: { width: 90, height: 24 },
  percent: { width: 24, textAlign: 'right', color: '#fff', fontSize: fontSize.xs },
}));
