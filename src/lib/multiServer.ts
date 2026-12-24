/**
 * Several servers at once: the profile in use, plus any other saved profiles
 * whose music is listed and played alongside it.
 *
 * What comes from the other server carries its mark in front of every id
 * (`~k3j9~…`), so a song says where it lives wherever it ends up: the queue, a
 * download, the history. `api/backend.ts` reads the mark and asks that server.
 *
 * shortcut: the others are asked without a library filter and not at all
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

const SHOW_KEY = 'resonus.showServer';
const PREFS_KEY = 'resonus.serverPrefs';

export interface ServerPrefs {
  /** A song, album that several servers have is listed once. */
  dedupe: boolean;
  /** A row on Home with what the others added. */
  friendNew: boolean;
  /** The same for your own server only. */
  mineNew: boolean;
  /** "Copy to my server" on another server's song. */
  copy: boolean;
  /** The folder on this computer that your own server reads its music from. */
  copyFolder: string;
}

export const useExtraServer = create<{
  keys: string[];
  toggle: (key: string) => void;
  /** Name the server on every song, while there is more than one. */
  show: boolean;
  setShow: (show: boolean) => void;
  prefs: ServerPrefs;
  setPrefs: (p: Partial<ServerPrefs>) => void;
  /** Which library Search looks in: '' all of them, 'mine', or another server's key. Not kept. */
  searchIn: string;
  setSearchIn: (searchIn: string) => void;
}>((set, get) => ({
  keys: [],
  show: true,
  searchIn: '',
  setSearchIn: (searchIn) => set({ searchIn }),
  prefs: { dedupe: true, friendNew: true, mineNew: true, copy: true, copyFolder: '' },
  setPrefs: (p) => {
    const prefs = { ...get().prefs, ...p };
    set({ prefs });
    void setItem(PREFS_KEY, JSON.stringify(prefs));
  },
  setShow: (show) => {
    set({ show });
    void setItem(SHOW_KEY, show ? '1' : '0');
  },
  toggle: (key) => {
    const { keys } = get();
    const next = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
    set({ keys: next });
    void setItem(KEY, JSON.stringify(next));
  },
}));

/** Read before the first screen asks for anything. */
export const extraServerReady: Promise<void> = Promise.all([getItem(KEY), getItem(SHOW_KEY), getItem(PREFS_KEY)])
  .then(([stored, show, prefs]) => {
    useExtraServer.setState((s) => ({ show: show !== '0', prefs: { ...s.prefs, ...(prefs ? JSON.parse(prefs) : {}) } }));
    if (!stored) return;
    // Up to release 31 there was one, kept as it was.
    useExtraServer.setState({ keys: stored.startsWith('[') ? (JSON.parse(stored) as string[]) : [stored] });
  })
  .catch(() => {});

/**
 * Where a song is from, to say so beside it: the other server's address, or ''
 * for the server in use. Null when everything is from one server.
 */
export function originOf(id: string): string | null {
  const active = source().auth;
  if (!active || (!isForeign(id) && extrasFor(active).length === 0)) return null;
  const r = route(active, id);
  if (isForeign(r.id)) return null;
  return r.mark ? primaryUrl(r.auth).replace(/^https?:\/\//, '').replace(/\/+$/, '') : '';
}

/** The servers to ask along with `auth`: only when `auth` is the profile in use. */
export function extrasFor(auth: SubsonicAuth): SubsonicAuth[] {
  const { keys } = useExtraServer.getState();
  const { auth: active, profiles } = source();
  if (keys.length === 0 || !active || serverKey(active) !== serverKey(auth)) return [];
  return profiles.filter((p) => serverKey(p) !== serverKey(active) && keys.includes(serverKey(p)));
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
 * to the server they are stored on, `home`: its own as they are, and another's
 * as `~<server>~id`, the server named by a hash of its address. Up to release
 * 31 it was a bare `~id`, for the one other server there could be.
 */

const addressHash = (url: string) => hashKey(url.replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase());

export function toWire(home: SubsonicAuth, id: string): string {
  const active = source().auth;
  if (!active) return id;
  const r = route(active, id);
  return serverKey(r.auth) === serverKey(home) ? r.id : `~${addressHash(primaryUrl(r.auth))}~${r.id}`;
}

export function fromWire(home: SubsonicAuth, wire: string): string {
  const active = source().auth;
  if (!active) return wire.startsWith('~') ? `~?~${wire}` : wire;
  const theirs = /^~(?:([^~]*)~)?(.*)$/.exec(wire);
  let owner: SubsonicAuth | undefined = home;
  let raw = wire;
  if (theirs) {
    raw = theirs[2];
    const others = [active, ...extrasFor(active)].filter((p) => serverKey(p) !== serverKey(home));
    // With one other server it is that one, whatever address each of us uses
    // for it. shortcut: with more, its address has to be among the profile's.
    // A bare one dates from when there was one other: the first ticked.
    owner =
      others.length === 1 || theirs[1] === undefined
        ? others[0]
        : others.find((p) => [primaryUrl(p), p.serverUrl, ...(p.urls ?? [])].some((u) => addressHash(u) === theirs[1]));
  }
  // No such server here: left marked, so nothing looks it up by mistake.
  if (!owner) return `~?~${raw}`;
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
  return !!active && extrasFor(active).some((p) => id.startsWith(markOf(p)));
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

export const WAIT_MS = 8000;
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

/** It answered: no need to leave it alone any longer. */
export function reached(a: SubsonicAuth): void {
  down.delete(serverKey(a));
}

/** Asks every one of the others, each on its own. */
export function askAll<T>(extras: SubsonicAuth[], empty: T, fn: (a: SubsonicAuth) => Promise<T>): Promise<T[]> {
  return Promise.all(extras.map((extra) => ask(extra, empty, fn)));
}

/** Yours first, then theirs, leaving out what you already have. */
export function join<T>(mine: T[], others: T[][], same: (x: T) => string): T[] {
  return others.reduce((all, theirs) => {
    const have = new Set(all.map(same));
    return [...all, ...theirs.filter((x) => !have.has(same(x)))];
  }, mine);
}

/** Turn by turn, for lists with no order of their own to sort by. */
export function weave<T>(mine: T[], others: T[][], same: (x: T) => string): T[] {
  const seen = new Set(mine.map(same));
  const lists = [
    mine,
    ...others.map((theirs) => {
      const fresh = theirs.filter((x) => !seen.has(same(x)));
      fresh.forEach((x) => seen.add(same(x)));
      return fresh;
    }),
  ];
  const out: T[] = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) {
    for (const list of lists) if (i < list.length) out.push(list[i]);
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
 * One page out of several libraries: each is read down to the end of the page,
 * they are put in order and the page is cut from that.
 */
export async function pageOfAll<T>(
  auth: SubsonicAuth,
  extras: SubsonicAuth[],
  size: number,
  offset: number,
  page: (a: SubsonicAuth, size: number, offset: number) => Promise<T[]>,
  same: (x: T) => string,
  order?: (a: T, b: T) => number,
): Promise<T[]> {
  const depth = offset + size;
  const [mine, ...others] = await Promise.all([
    top(depth, (s, o) => page(auth, s, o)),
    // Each request has its own wait: a deep page takes several.
    ...extras.map((extra) => top(depth, (s, o) => ask<T[]>(extra, [], (a) => page(a, s, o)))),
  ]);
  const all = order ? join(mine, others, same).sort(order) : weave(mine, others, same);
  return all.slice(offset, depth);
}
