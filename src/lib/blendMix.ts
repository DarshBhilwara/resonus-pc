import type { Song } from '@/api/subsonic';

export const BLEND_LENGTH = 40;

const name = (s: Song) => `${s.artist ?? ''}|${s.title}`.toLowerCase();

function shuffled<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Turn and turn about, one of each listener's, each song once. */
export function blendMix(tastes: Song[][], random: () => number = Math.random): Song[] {
  const piles = tastes.map((t) => shuffled(t, random));
  const seen = new Set<string>();
  const out: Song[] = [];
  while (out.length < BLEND_LENGTH && piles.some((p) => p.length)) {
    for (const pile of piles) {
      let song = pile.shift();
      while (song && seen.has(name(song))) song = pile.shift();
      if (!song || out.length >= BLEND_LENGTH) continue;
      seen.add(name(song));
      out.push(song);
    }
  }
  return out;
}
