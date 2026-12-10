/**
 * expo-media-library/legacy for the desktop: what Android calls "the music on
 * the phone" is the user's Music folder here.
 *
 * Only what the library scanner asks of it (src/lib/localLibrary.ts): a
 * permission that is always granted, and audio assets in pages. The files are
 * found by walking the folder once, and the pages are cut from that list.
 */
import { callAsync, pathToUri, stat } from './rfs';

export const MediaType = { audio: 'audio' } as const;

const granted = { granted: true as const, canAskAgain: true, status: 'granted' as const, expires: 'never' as const };
export const getPermissionsAsync = async (..._args: unknown[]) => granted;
export const requestPermissionsAsync = async (..._args: unknown[]) => granted;

const AUDIO = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|alac|ape|wv|aiff?|mka)$/i;

type Asset = { id: string; uri: string; filename: string; duration: number; modificationTime: number };

async function walk(dir: string, out: Asset[], depth = 0): Promise<void> {
  if (depth > 12) return;
  let names: string[];
  try {
    names = await callAsync<string[]>('list', { p: dir });
  } catch {
    return;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const path = `${dir}/${name}`;
    if (AUDIO.test(name)) {
      const st = await stat(path);
      out.push({ id: path, uri: pathToUri(path), filename: name, duration: 0, modificationTime: st.mtime });
    } else if (!/\.[a-z0-9]{1,5}$/i.test(name) || (await stat(path)).isDir) {
      await walk(path, out, depth + 1);
    }
  }
}

let listing: Promise<Asset[]> | null = null;

export async function getAssetsAsync(options: { first?: number; after?: string } = {}) {
  const music = (typeof window !== 'undefined' && window.__RESONUS__?.musicDir) || null;
  // Asked again, it looks again: a scan is how new music is noticed.
  if (!options.after || !listing) {
    listing = (async () => {
      const out: Asset[] = [];
      if (music) await walk(music.replace(/\/+$/, ''), out);
      return out;
    })();
  }
  const all = await listing;
  const first = options.first ?? 20;
  const from = options.after ? Number(options.after) : 0;
  const assets = all.slice(from, from + first);
  const end = from + assets.length;
  return {
    assets,
    endCursor: String(end),
    hasNextPage: end < all.length,
    totalCount: all.length,
  };
}
