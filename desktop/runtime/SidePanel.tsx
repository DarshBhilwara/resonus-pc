/**
 * The queue or the lyrics beside the library, in a window wide enough.
 *
 * It borrows the app's own two screens, drawn at the panel's width, so
 * reordering, a Jam's votes and following the words all work as they do there.
 */
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { createPortal } from 'react-dom';

import LyricsScreen from '@/app/lyrics';
import QueueScreen from '@/app/queue';
import { useT } from '@/i18n';
import { colors, fontSize, radius, spacing, themed, useTheme } from '@/theme';

import { InPanel, PANEL_WIDTH, takeRight, usePanel, type PanelView } from './panelSize';
import { useFrame, useShell } from '../shell/frame';
import { usePanelRoom } from './PanelButton';

export function SidePanel() {
  useTheme();
  const t = useT();
  const room = usePanelRoom();
  const view = usePanel((s) => s.view);
  const show = usePanel((s) => s.show);
  // The desktop layout has a right side of its own.
  const shell = useShell();
  const open = room && (view === 'queue' || view === 'lyrics') && !shell;

  useEffect(() => {
    // Asked now and not at render: the layout may have come on in between, and
    // then the edges are its own.
    if (!useFrame.getState().on) takeRight(open ? PANEL_WIDTH : 0);
  }, [open, shell]);

  if (!open) return null;
  const tabs: [PanelView, string][] = [
    ['queue', t('Queue')],
    ['lyrics', t('Lyrics')],
  ];
  return createPortal(
    <View style={styles.panel}>
      <View style={styles.tabs}>
        {tabs.map(([key, label]) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === key }}
            style={[styles.tab, view === key && { backgroundColor: colors.accent }]}
            onPress={() => show(key)}
          >
            <Text style={[styles.tabText, view === key && { color: colors.onAccent }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <InPanel.Provider value>{view === 'lyrics' ? <LyricsScreen /> : <QueueScreen />}</InPanel.Provider>
    </View>,
    document.body,
  );
}

const styles = themed((colors) => ({
  panel: {
    position: 'fixed' as 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: PANEL_WIDTH,
    backgroundColor: colors.background,
    borderLeftWidth: 1,
    borderLeftColor: colors.highlight,
  },
  tabs: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  tab: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHighlight,
  },
  tabText: { color: colors.text, fontSize: fontSize.sm },
}));
