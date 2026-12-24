/** Bars that follow the music, under the cover in the full player. The levels
 *  are measured by the engine, and only while the bars are on screen. */
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef } from 'react';

import { colors } from '@/theme';

import { isDesktop, useDesktopSettings } from './settings';

export const VISUALIZER_HEIGHT = 28;
const BARS = 10;
/** How often the engine is asked; CSS smooths what is in between. */
const EVERY_MS = 66;

/** More than one player screen can be mounted; the engine listens while any is. */
let showing = 0;
function listen(on: boolean) {
  showing += on ? 1 : -1;
  void invoke('audio_set_visualizer', { on: showing > 0 });
}

export function DesktopVisualizer({ playing, width }: { playing: boolean; width: number }) {
  const on = useDesktopSettings((d) => d.settings.visualizer) && isDesktop;
  return on ? <Bars playing={playing} width={width} /> : null;
}

function Bars({ playing, width }: { playing: boolean; width: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listen(true);
    return () => listen(false);
  }, []);
  useEffect(() => {
    const set = (levels: number[]) => {
      [...(box.current?.children ?? [])].forEach((bar, i) => {
        (bar as HTMLElement).style.transform = `scaleY(${Math.max(0.06, levels[i] ?? 0)})`;
      });
    };
    if (!playing) return set([]);
    // No point drawing what nobody can see.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void invoke<number[]>('audio_levels').then(set);
    }, EVERY_MS);
    return () => {
      clearInterval(timer);
      set([]);
    };
  }, [playing]);
  return (
    <div
      ref={box}
      aria-hidden
      style={{ display: 'flex', alignItems: 'flex-end', gap: 4, width, height: VISUALIZER_HEIGHT, alignSelf: 'center', pointerEvents: 'none' }}
    >
      {Array.from({ length: BARS }, (_, i) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: '100%',
            borderRadius: 2,
            backgroundColor: colors.accent,
            transformOrigin: 'bottom',
            transform: 'scaleY(0.06)',
            transition: `transform ${EVERY_MS}ms linear`,
            willChange: 'transform',
          }}
        />
      ))}
    </div>
  );
}
