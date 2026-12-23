/**
 * The bars on the row that is playing (src/components/PlayingBars.tsx), for the
 * desktop: all four move together eight times a second, so the list repaints
 * eight times a second and not sixty.
 */
import { createElement } from 'react';

import { useAccent } from '@/hooks/useAccent';
import { usePlayerStore } from '@/store/player';

import { keyframes } from './motion';

const TICK_MS = 125;
/** Height of each bar at every tick, as a fraction. */
const HEIGHTS = [
  [0.3, 0.55, 0.85, 1, 0.75, 0.45, 0.25, 0.5, 0.8, 0.95, 0.6, 0.35, 0.55, 0.9, 0.7, 0.4],
  [0.7, 0.9, 0.6, 0.35, 0.5, 0.8, 1, 0.75, 0.4, 0.25, 0.45, 0.75, 0.95, 0.65, 0.3, 0.5],
  [0.5, 0.3, 0.45, 0.7, 0.95, 0.8, 0.5, 0.3, 0.6, 0.85, 1, 0.7, 0.4, 0.25, 0.55, 0.75],
  [0.9, 0.7, 0.4, 0.25, 0.4, 0.65, 0.85, 1, 0.7, 0.5, 0.3, 0.55, 0.75, 0.95, 0.8, 0.6],
];
/** How low a bar sits when nothing is playing. */
const REST = 0.22;

const frames = (heights: number[]) =>
  heights.map((h, i) => `${(i / heights.length) * 100}% {transform: scaleY(${h})}`).join('');

export function PlayingBars({ size = 16, color }: { size?: number; color?: string }) {
  const accent = useAccent();
  const playing = usePlayerStore((s) => s.isPlaying);
  return createElement(
    'div',
    { style: { display: 'flex', height: size, alignItems: 'flex-end', justifyContent: 'center', gap: 3 } },
    HEIGHTS.map((heights, i) =>
      createElement('div', {
        key: i,
        style: {
          width: 3,
          height: '100%',
          borderRadius: 999,
          backgroundColor: color ?? accent,
          transformOrigin: 'bottom',
          transform: `scaleY(${REST})`,
          animation: playing
            ? `${keyframes(`resonus-bar-${i}`, frames(heights))} ${TICK_MS * heights.length}ms step-end infinite`
            : undefined,
        },
      }),
    ),
  );
}
