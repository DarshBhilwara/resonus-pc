/** Which songs a smart playlist holds. No imports, so it can be tested. */

export type Rules = {
  /** Empty or 0 means the rule is not used. */
  notPlayedMonths?: number;
  neverPlayed?: boolean;
  minPlays?: number;
  addedDays?: number;
  favorite?: boolean;
  minRating?: number;
  genre?: string;
  yearFrom?: number;
  yearTo?: number;
  order: 'random' | 'most' | 'oldest' | 'newest';
  limit: number;
};

type Song = {
  playCount?: number;
  played?: string;
  created?: string;
  starred?: string;
  userRating?: number;
  genre?: string;
  genres?: { name: string }[];
  year?: number;
};

const DAY = 86_400_000;
const time = (v?: string) => (v ? Date.parse(v) || 0 : 0);

export function matches(s: Song, r: Rules, now: number): boolean {
  if (r.notPlayedMonths) {
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - r.notPlayedMonths);
    // Never played counts as not played.
    if (time(s.played) > cutoff.getTime()) return false;
  }
  if (r.neverPlayed && (s.playCount || s.played)) return false;
  if (r.minPlays && (s.playCount ?? 0) < r.minPlays) return false;
  if (r.addedDays && !(time(s.created) >= now - r.addedDays * DAY)) return false;
  if (r.favorite && !s.starred) return false;
  if (r.minRating && (s.userRating ?? 0) < r.minRating) return false;
  if (r.genre?.trim()) {
    const want = r.genre.trim().toLowerCase();
    const all = s.genres?.length ? s.genres.map((g) => g.name) : [s.genre ?? ''];
    if (!all.some((g) => g.toLowerCase().includes(want))) return false;
  }
  if (r.yearFrom && (s.year ?? 0) < r.yearFrom) return false;
  if (r.yearTo && (!s.year || s.year > r.yearTo)) return false;
  return true;
}

export function pick<T extends Song>(songs: T[], r: Rules, now = Date.now(), random = Math.random): T[] {
  const out = songs.filter((s) => matches(s, r, now));
  if (r.order === 'random') {
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
  } else if (r.order === 'most') out.sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0));
  else if (r.order === 'oldest') out.sort((a, b) => time(a.played) - time(b.played));
  else out.sort((a, b) => time(b.created) - time(a.created));
  return out.slice(0, r.limit > 0 ? r.limit : 100);
}
