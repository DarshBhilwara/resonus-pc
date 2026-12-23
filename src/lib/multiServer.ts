/**
 * Two servers at once: the profile in use, plus one other saved profile whose
 * music is listed and played alongside it.
 *
 * What comes from the other server carries its mark in front of every id
 * (`~k3j9~…`), so a song says where it lives wherever it ends up: the queue, a
 * download, the history. `api/backend.ts` reads the mark and asks that server.
 *
 * shortcut: the other server is asked without a library filter and not at all
 * while the profile in use is filtered to some of its own libraries; add a
 * filter per server when someone needs it.
 */
import { create } from 'zustand';

import { getSong, type Song, type SubsonicAuth } from '@/api/subsonic';
import { hashKey } from '@/lib/hashKey';
import { primaryUrl } from '@/lib/serverUrls';
import { getItem, setItem } from '@/lib/storage';

const KEY = 'resonus.extraServer';

export function serverKey(a: SubsonicAuth): string {
  return `${primaryUrl(a)}|${a.username}`;
}

export function markOf(a: SubsonicAuth): string {
  return `~${hashKey(serverKey(a))}~`;
}

/** An id that belongs to the other server, not to the profile in use. */
export function isForeign(id: string | undefined): boolean {
  return !!id && id.startsWith('~');
}

type Source = () => { auth: SubsonicAuth | null; profiles: SubsonicAuth[] };
let source: Source = () => ({ auth: null, profiles: [] });

/** Given by the session store, which this cannot import without a circle. */
export function setServerSource(s: Source): void {
  source = s;
}

export const useExtraServer = create<{ key: string | null; set: (key: string | null) => void }>((set) => ({
  key: null,
  set: (key) => {
    set({ key });
    void setItem(KEY, key ?? '');
  },
}));

/** Read before the first screen asks for anything. */
export const extraServerReady: Promise<void> = getItem(KEY)
  .then((key) => {
    if (key) useExtraServer.setState({ key });
  })
  .catch(() => {});

/** The other server to ask along with `auth`: only when `auth` is the profile in use. */
export function extraFor(auth: SubsonicAuth): SubsonicAuth | null {
  const key = useExtraServer.getState().key;
  if (!key) return null;
  const { auth: active, profiles } = source();
  if (!active || serverKey(active) !== serverKey(auth) || key === serverKey(active)) return null;
  return profiles.find((p) => serverKey(p) === key) ?? null;
}

/**
 * The server an id belongs to, and the id as that server knows it. Any saved
 * profile counts, so what is already queued or downloaded keeps playing after
 * the second server is switched off.
 */
export function route(auth: SubsonicAuth, id: string): { auth: SubsonicAuth; id: string; mark: string } {
  if (!isForeign(id)) return { auth, id, mark: '' };
  const mark = id.slice(0, id.indexOf('~', 1) + 1);
  const owner = source().profiles.find((p) => markOf(p) === mark);
  return owner ? { auth: owner, id: id.slice(mark.length), mark } : { auth, id, mark: '' };
}

/*
 * Ids that others read (a Jam's room, a shared playlist) are written relative
 * to the server they are stored on, `home`: its own as they are, and those of
 * the other server with a bare `~`. Two people with an account on each other's
 * server read both the same way, whichever of the two they use themselves.
 */

/** The second server's profile, as seen from `home`: whichever of the two it is not. */
export function otherThan(home: SubsonicAuth): SubsonicAuth | null {
  const active = source().auth;
  if (!active) return null;
  const extra = extraFor(active);
  if (!extra) return null;
  return serverKey(home) === serverKey(active) ? extra : active;
}

export function toWire(home: SubsonicAuth, id: string): string {
  const active = source().auth;
  if (!active) return id;
  const r = route(active, id);
  return serverKey(r.auth) === serverKey(home) ? r.id : `~${r.id}`;
}

export function fromWire(home: SubsonicAuth, wire: string): string {
  const active = source().auth;
  const theirs = wire.startsWith('~');
  const owner = theirs ? otherThan(home) : home;
  const raw = theirs ? wire.slice(1) : wire;
  // No second server here: left marked, so nothing looks it up by mistake.
  if (!owner || !active) return `~?~${raw}`;
  return serverKey(owner) === serverKey(active) ? raw : markOf(owner) + raw;
}

/** One song by its id, from whichever server has it; null when neither does. */
export async function songById(auth: SubsonicAuth, id: string): Promise<Song | null> {
  const r = route(auth, id);
  if (isForeign(r.id)) return null;
  const song = await getSong(r.auth, r.id);
  return song && marked(song, r.mark);
}

/** Is this a song of one of the two servers in use? */
export function inUse(id: string): boolean {
  if (!isForeign(id)) return true;
  const active = source().auth;
  const extra = active && extraFor(active);
  return !!extra && id.startsWith(markOf(extra));
}

const ID_FIELDS = new Set(['id', 'albumId', 'artistId', 'coverArt', 'parent']);

/** Marks every id in an answer from the other server. */
export function marked<T>(value: T, mark: string): T {
  if (!mark) return value;
  if (Array.isArray(value)) return value.map((v) => marked(v, mark)) as T;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = ID_FIELDS.has(k) && typeof v === 'string' && v ? mark + v : marked(v, mark);
  }
  return out as T;
}

const WAIT_MS = 8000;
const REST_MS = 60_000;
const down = new Map<string, number>();

/**
 * Asks the other server, and answers `empty` when it cannot: a friend's server
 * being off must not take your own music with it. One that did not answer is
 * left alone for a minute, so every screen is not held up waiting for it.
 */
export async function ask<T>(extra: SubsonicAuth, empty: T, fn: (a: SubsonicAuth) => Promise<T>): Promise<T> {
  const key = serverKey(extra);
  if ((down.get(key) ?? 0) > Date.now()) return empty;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      fn(extra),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), WAIT_MS);
      }),
    ]);
    return marked(answer, markOf(extra));
  } catch (e) {
    if ((e as Error).message === 'timeout' || (e as { isNetwork?: boolean }).isNetwork) {
      down.set(key, Date.now() + REST_MS);
    }
    return empty;
  } finally {
    clearTimeout(timer);
  }
}

/** Yours first, then theirs, leaving out what you already have. */
export function join<T>(mine: T[], theirs: T[], same: (x: T) => string): T[] {
  const have = new Set(mine.map(same));
  return [...mine, ...theirs.filter((x) => !have.has(same(x)))];
}

/** Turn by turn, for lists with no order of their own to sort by. */
export function weave<T>(mine: T[], theirs: T[], same: (x: T) => string): T[] {
  const have = new Set(mine.map(same));
  const rest = theirs.filter((x) => !have.has(same(x)));
  const out: T[] = [];
  for (let i = 0; i < Math.max(mine.length, rest.length); i++) {
    if (i < mine.length) out.push(mine[i]);
    if (i < rest.length) out.push(rest[i]);
  }
  return out;
}

/** The most a server hands over in one request. */
const CHUNK = 500;

async function top<T>(depth: number, page: (size: number, offset: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  while (all.length < depth) {
    const size = Math.min(CHUNK, depth - all.length);
    const got = await page(size, all.length);
    all.push(...got);
    if (got.length < size) break;
  }
  return all;
}

/**
 * One page out of two libraries: each is read down to the end of the page, the
 * two are put in order and the page is cut from that.
 */
export async function pageOfBoth<T>(
  auth: SubsonicAuth,
  extra: SubsonicAuth,
  size: number,
  offset: number,
  page: (a: SubsonicAuth, size: number, offset: number) => Promise<T[]>,
  same: (x: T) => string,
  order?: (a: T, b: T) => number,
): Promise<T[]> {
  const depth = offset + size;
  const [mine, theirs] = await Promise.all([
    top(depth, (s, o) => page(auth, s, o)),
    // Each request has its own wait: a deep page takes several.
    top(depth, (s, o) => ask<T[]>(extra, [], (a) => page(a, s, o))),
  ]);
  const all = order ? join(mine, theirs, same).sort(order) : weave(mine, theirs, same);
  return all.slice(offset, depth);
}
