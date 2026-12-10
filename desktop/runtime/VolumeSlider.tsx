/**
 * A volume slider above the mini player. Phones have buttons for this; a
 * desktop window does not.
 *
 * Shown with the mini player, so it is wherever the music is. It is the same
 * volume the arrow keys and MPRIS change (`setVolume`), on top of which the
 * app applies ReplayGain.
 */
import Slider from '@react-native-community/slider';
import { Pressable, Text, View } from 'react-native';

import Icon from '@/components/Icon';
import { usePlayerStore } from '@/store/player';
import { colors, fontSize, spacing, themed, useTheme } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

export function DesktopVolume() {
  useTheme();
  const show = useDesktopSettings((d) => d.settings.showVolume);
  const volume = usePlayerStore((s) => s.volume);
  const setVolume = usePlayerStore((s) => s.setVolume);
  if (!isDesktop || !show) return null;

  const icon = volume === 0 ? 'volume-mute-outline' : volume < 0.5 ? 'volume-medium-outline' : 'volume-high-outline';
  return (
    <View style={styles.bar}>
      {/* Mute and back, to where it was. */}
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => setVolume(volume === 0 ? 0.3 : 0)}
      >
        <Icon name={icon} size={20} color={colors.textMuted} />
      </Pressable>
      <Slider
        style={styles.slider}
        minimumValue={0}
        maximumValue={1}
        step={0.01}
        value={volume}
        onValueChange={setVolume}
        minimumTrackTintColor={colors.text}
        maximumTrackTintColor={colors.mediaTrack}
        thumbTintColor={colors.text}
      />
      <Text style={styles.percent}>{Math.round(volume * 100)}</Text>
    </View>
  );
}

const styles = themed((colors) => ({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xs,
  },
  slider: { flex: 1, height: 28 },
  percent: { width: 28, textAlign: 'right', color: colors.textMuted, fontSize: fontSize.sm },
}));
