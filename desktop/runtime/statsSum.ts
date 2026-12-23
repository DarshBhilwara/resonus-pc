/** The sums behind the listening stats. No imports, so it can be tested. */

/** One song's month: how often it was listened to and for how long. */
export type Heard = { title: string; artist: string; coverArt?: string; plays: number; sec: number };
export type Month = Record<string, Heard>;

export function addListen(month: Month, id: string, song: Omit<Heard, 'plays' | 'sec'>, sec: number): Month {
  const was = month[id];
  return { ...month, [id]: { ...song, plays: (was?.plays ?? 0) + 1, sec: (was?.sec ?? 0) + sec } };
}

export function summarise(months: Month[], top = 10) {
  const songs = new Map<string, Heard & { id: string }>();
  for (const month of months) {
    for (const [id, h] of Object.entries(month)) {
      const was = songs.get(id);
      songs.set(id, { ...h, id, plays: (was?.plays ?? 0) + h.plays, sec: (was?.sec ?? 0) + h.sec });
    }
  }
  const artists = new Map<string, { name: string; plays: number; sec: number }>();
  let plays = 0;
  let sec = 0;
  for (const s of songs.values()) {
    plays += s.plays;
    sec += s.sec;
    if (!s.artist) continue;
    const a = artists.get(s.artist) ?? { name: s.artist, plays: 0, sec: 0 };
    artists.set(s.artist, { name: a.name, plays: a.plays + s.plays, sec: a.sec + s.sec });
  }
  const best = <T extends { plays: number; sec: number }>(list: Iterable<T>) =>
    [...list].sort((a, b) => b.plays - a.plays || b.sec - a.sec).slice(0, top);
  return { plays, sec, songs: best(songs.values()), artists: best(artists.values()) };
}
