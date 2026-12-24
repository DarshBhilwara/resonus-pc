/**
 * Word-by-word lyrics for the desktop: a word lights up as it is sung.
 *
 * The app sweeps each word with a native mask, which the web view draws as a
 * black slab. Here a word fades to its lit colour in the time it lasts, and
 * nothing runs but for the line being sung.
 */
import { useEffect, useRef, useState } from 'react';
import { Text, type TextStyle } from 'react-native';

import type { LyricWord } from '@/api/subsonic';
import { usePlaying } from '@/store/jam';
import { usePlayerStore } from '@/store/player';

/** Ahead of the voice, as the app is: a word lit late reads as wrong. */
const LEAD_MS = 60;

export function KaraokeWords({ words, active, centered, textStyle, activeColor, inactiveColor, paddingVertical }: {
  words: LyricWord[];
  active: boolean;
  centered: boolean;
  textStyle: TextStyle;
  activeColor: string;
  inactiveColor: string;
  paddingVertical: number;
}) {
  const playing = usePlaying();
  const [sung, setSung] = useState(0);
  // Where the song was at the last beat, and when that was.
  const beat = useRef({ ms: 0, at: 0 });

  useEffect(() => {
    if (!active) return;
    const take = () => {
      beat.current = { ms: usePlayerStore.getState().positionSec * 1000, at: performance.now() };
    };
    take();
    const stop = usePlayerStore.subscribe((s, before) => {
      if (s.positionSec !== before.positionSec) take();
    });
    let frame = 0;
    const look = () => {
      const { ms, at } = beat.current;
      const now = ms + (playing ? (performance.now() - at) * usePlayerStore.getState().speed : 0) + LEAD_MS;
      setSung(words.filter((w) => w.start <= now).length);
      frame = requestAnimationFrame(look);
    };
    look();
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [active, playing, words]);

  return (
    <Text style={[textStyle, { color: inactiveColor, paddingVertical, textAlign: centered ? 'center' : 'left' }]}>
      {words.map((w, i) => {
        const lit = active && i < sung;
        const lasts = Math.min(900, Math.max(120, (w.end ?? words[i + 1]?.start ?? w.start + 300) - w.start));
        return (
          <Text
            key={i}
            style={[
              { color: lit ? activeColor : inactiveColor },
              { transitionProperty: 'color', transitionDuration: `${lit ? lasts : 200}ms`, transitionTimingFunction: 'linear' } as object,
            ]}
          >
            {w.value}
          </Text>
        );
      })}
    </Text>
  );
}
