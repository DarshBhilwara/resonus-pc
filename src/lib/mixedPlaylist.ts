/**
 * A playlist with songs from two servers.
 *
 * A server's playlist can only hold its own songs, so the others are noted at
 * the end of its description: where each one stands in the list and its id on
 * the other server (ids written as in lib/multiServer). Everything else about
 * it is an ordinary playlist, and other apps show the songs the server has.
 */
export type Guest = [position: number, id: string];

const MARK = 'resonus:mixed ';

/** The description as written by a person, and the songs noted after it. */
export function readComment(comment: string | undefined): { text: string; guests: Guest[] } {
  const all = comment ?? '';
  const at = all.lastIndexOf(MARK);
  if (at < 0) return { text: all, guests: [] };
  try {
    const guests = (JSON.parse(all.slice(at + MARK.length)) as Guest[])
      .filter((g) => Number.isInteger(g[0]) && typeof g[1] === 'string')
      .sort((a, b) => a[0] - b[0]);
    return { text: all.slice(0, at).replace(/\n$/, ''), guests };
  } catch {
    return { text: all, guests: [] };
  }
}

export function writeComment(text: string, guests: Guest[]): string {
  if (guests.length === 0) return text;
  return `${text}${text ? '\n' : ''}${MARK}${JSON.stringify(guests)}`;
}

/** The server's songs with the others put back in their places. */
export function weaveIn<T>(own: T[], guests: { at: number; song: T }[]): T[] {
  const out = [...own];
  for (const g of guests) out.splice(Math.min(g.at, out.length), 0, g.song);
  return out;
}

/**
 * Takes out what stands at `index` of the woven list: `own` is which of the
 * server's songs to remove, null when it was one of the others.
 */
export function removeAt(guests: Guest[], index: number, ownCount: number): { guests: Guest[]; own: number | null } {
  // Where each really stands: one noted past the end sits at the end.
  const total = ownCount + guests.length;
  const stands = guests.map(([at, id], n): Guest => [Math.min(at, total - guests.length + n), id]);
  const hit = stands.findIndex(([at]) => at === index);
  const own = hit >= 0 ? null : index - stands.filter(([at]) => at < index).length;
  const left = stands
    .filter((_, n) => n !== hit)
    .map(([at, id]): Guest => [at > index ? at - 1 : at, id]);
  return { guests: left, own };
}
