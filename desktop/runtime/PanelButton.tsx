/** The buttons the desktop adds to the mini player when the window has room:
 *  the side panel and the mini window. */
import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';

import Icon from '@/components/Icon';
import { useT } from '@/i18n';
import { colors } from '@/theme';

import { enterMini } from './mini';
import { PANEL_MIN_WINDOW, usePanel } from './panelSize';
import { isDesktop, useDesktopSettings } from './settings';

/** The window's own width, panel or not. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth));
  useEffect(() => {
    // The phone renders this too, and its `window` has no events.
    if (!isDesktop) return;
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

/** Whether there is a side panel to open: switched on, and room for it. */
export function usePanelRoom(): boolean {
  const on = useDesktopSettings((d) => d.settings.sidePanel);
  return useWindowWidth() >= PANEL_MIN_WINDOW && on && isDesktop;
}

export function DesktopMiniPlayerButtons() {
  const t = useT();
  const panel = usePanelRoom();
  const view = usePanel((s) => s.view);
  const show = usePanel((s) => s.show);
  const mini = useDesktopSettings((d) => d.settings.miniWindow);
  const width = useWindowWidth();
  if (!isDesktop) return null;
  return (
    <>
      {mini && width >= 600 ? (
        <Pressable
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('Mini window')}
          onPress={(e) => {
            e.stopPropagation();
            void enterMini();
          }}
        >
          <Icon name="contract-outline" size={22} color={colors.text} />
        </Pressable>
      ) : null}
      {panel ? (
        <Pressable
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('Side panel')}
          accessibilityState={{ expanded: view !== null }}
          onPress={(e) => {
            e.stopPropagation();
            show(view ? null : 'queue');
          }}
        >
          <Icon name="list-outline" size={22} color={view ? colors.accent : colors.text} />
        </Pressable>
      ) : null}
    </>
  );
}
