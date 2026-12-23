/**
 * Which song is drawn under a point of the window.
 *
 * The app's rows and cards were made for a long press and a swipe, and there
 * are many kinds of them. Rather than teaching each one the right mouse
 * button, this asks React: from the element under the mouse up through its
 * components, the first one that was given a song says which.
 */
import type { Song } from '@/api/subsonic';
import type { SongMenuContext } from '@/store/songMenu';

type Fiber = { return: Fiber | null; memoizedProps: Record<string, unknown> | null };

export type SongHit = {
  song: Song;
  /** Its place in a playlist that can be edited, so it can be removed from it. */
  context?: SongMenuContext;
  /** Its place in the queue, for a row of the queue. */
  queueIndex?: number;
};

const isSong = (v: unknown): v is Song =>
  !!v && typeof v === 'object' && typeof (v as Song).id === 'string' && typeof (v as Song).title === 'string';

/** A row is a handful of components deep; past this it is the page. */
const MAX_DEPTH = 60;

export function songAt(el: Element): SongHit | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  let fiber = key ? (el as unknown as Record<string, Fiber>)[key] : null;
  for (let i = 0; fiber && i < MAX_DEPTH; i++, fiber = fiber.return) {
    const p = fiber.memoizedProps;
    if (!p) continue;
    if (isSong(p.song)) return { song: p.song, context: p.menuContext as SongMenuContext | undefined };
    if (isSong(p.item) && typeof p.absIndex === 'number') return { song: p.item, queueIndex: p.absIndex };
  }
  return null;
}
