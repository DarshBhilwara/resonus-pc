/**
 * expo-file-system/legacy for Resonus Desktop, over the Rust bridge.
 * Only the parts Resonus uses are here.
 */
import { invoke } from '@tauri-apps/api/core';

import {
  base64ToBytes,
  bytesToBase64,
  cachePath,
  callAsync,
  documentPath,
  fetchRaw,
  pathToUri,
  startDownload,
  stat,
  uriToPath,
} from '../rfs';

// The paths from Rust end in '/', and pathToUri keeps that.
export const documentDirectory: string | null = pathToUri(documentPath);
export const cacheDirectory: string | null = pathToUri(cachePath);
export const bundleDirectory: string | null = null;

export enum EncodingType {
  UTF8 = 'utf8',
  Base64 = 'base64',
}

type ReadOptions = {
  encoding?: EncodingType | 'utf8' | 'base64';
  /** A piece of the file: the scanner reads the first bytes of every song. */
  position?: number;
  length?: number;
};

export async function getInfoAsync(uri: string, _options?: { size?: boolean; md5?: boolean }) {
  const st = await stat(uriToPath(uri));
  return st.exists
    ? {
        exists: true as const,
        isDirectory: st.isDir,
        size: st.size,
        modificationTime: st.mtime,
        uri,
      }
    : { exists: false as const, isDirectory: false as const, uri };
}

export async function readAsStringAsync(uri: string, options?: ReadOptions): Promise<string> {
  const params: Record<string, string | number> = { p: uriToPath(uri) };
  if (options?.length !== undefined) {
    params.pos = options.position ?? 0;
    params.len = options.length;
  }
  const res = await fetchRaw('read', params);
  if (options?.encoding === EncodingType.Base64) {
    return bytesToBase64(new Uint8Array(await res.arrayBuffer()));
  }
  return res.text();
}

export async function writeAsStringAsync(
  uri: string,
  contents: string,
  options?: ReadOptions,
): Promise<void> {
  const body =
    options?.encoding === EncodingType.Base64 ? base64ToBytes(contents) : contents;
  await callAsync('write', { p: uriToPath(uri) }, body);
}

export async function deleteAsync(uri: string, _options?: { idempotent?: boolean }) {
  // The bridge never fails on a missing path, which is what `idempotent` asks.
  await callAsync('rm', { p: uriToPath(uri) });
}

export async function makeDirectoryAsync(uri: string, options?: { intermediates?: boolean }) {
  await callAsync('mkdir', {
    p: uriToPath(uri),
    intermediates: options?.intermediates ?? false,
    // expo-file-system's legacy mkdir with `intermediates: false` still
    // succeeds when the folder is already there.
    idempotent: true,
  });
}

export async function readDirectoryAsync(uri: string): Promise<string[]> {
  return callAsync<string[]>('list', { p: uriToPath(uri) });
}

export async function copyAsync({ from, to }: { from: string; to: string }) {
  await callAsync('cp', { p: uriToPath(from), to: uriToPath(to) });
}

export async function moveAsync({ from, to }: { from: string; to: string }) {
  await callAsync('mv', { p: uriToPath(from), to: uriToPath(to) });
}

export async function getFreeDiskStorageAsync(): Promise<number> {
  return (await callAsync<{ free: number }>('disk', { p: uriToPath(documentDirectory!) })).free;
}

export async function getTotalDiskCapacityAsync(): Promise<number> {
  return (await callAsync<{ total: number }>('disk', { p: uriToPath(documentDirectory!) })).total;
}

// ── Downloads ───────────────────────────────────────────────────────────────

type DownloadOptions = { headers?: Record<string, string> };
type DownloadProgressData = { totalBytesWritten: number; totalBytesExpectedToWrite: number };
type DownloadResult = {
  uri: string;
  status: number;
  headers: Record<string, string>;
  mimeType: string | null;
};

export function createDownloadResumable(
  url: string,
  fileUri: string,
  options: DownloadOptions = {},
  callback?: (data: DownloadProgressData) => void,
) {
  let current: ReturnType<typeof startDownload> | undefined;
  let cancelled = false;
  return {
    async downloadAsync(): Promise<DownloadResult | undefined> {
      if (cancelled) return undefined;
      current = startDownload(
        fileUri,
        url,
        options.headers ?? {},
        callback &&
          ((p) =>
            callback({ totalBytesWritten: p.written, totalBytesExpectedToWrite: p.total })),
      );
      const res = await current.done;
      if (!res) return undefined;
      return {
        uri: fileUri,
        status: res.status,
        headers: res.headers,
        mimeType: res.headers['content-type'] ?? null,
      };
    },
    async cancelAsync(): Promise<void> {
      cancelled = true;
      await current?.cancel();
    },
    async pauseAsync(): Promise<never> {
      throw new Error('Pausing a download is not supported on desktop');
    },
    async resumeAsync(): Promise<never> {
      throw new Error('Resuming a download is not supported on desktop');
    },
    savable: () => ({ url, fileUri, options, resumeData: undefined }),
  };
}

export async function downloadAsync(
  url: string,
  fileUri: string,
  options: DownloadOptions = {},
): Promise<DownloadResult> {
  const res = await createDownloadResumable(url, fileUri, options).downloadAsync();
  if (!res) throw new Error('Download was cancelled');
  return res;
}

// ── Android-only ────────────────────────────────────────────────────────────

/**
 * Android's folder grants. On desktop the local library will use a native
 * folder picker instead (see desktop/README.md); until then the grant is
 * always refused, which is what the app already handles for a user who says no.
 */
/**
 * The Storage Access Framework, on plain folders. Android hands out document
 * URIs for a folder the user picked; here a folder is its own `file://` URI, so
 * the library scanner (src/lib/localLibrary.ts) runs unchanged.
 */
const AUDIO_NAME = /\.(mp3|flac|m4a|m4b|aac|ogg|oga|opus|wav|wma|alac|ape|wv|aiff?|mka|mp4)$/i;
/** What the scanner takes for a file by its name (it has no other way to tell). */
const LOOKS_LIKE_FILE = /\.[a-z0-9]{1,5}$/i;

export const StorageAccessFramework = {
  getUriForDirectoryInRoot: (folder: string) => folder,
  async requestDirectoryPermissionsAsync(initialUri?: string | null) {
    const start = initialUri ? uriToPath(initialUri) : undefined;
    const dir = await invoke<string | null>('pick_folder', { start });
    return dir ? { granted: true as const, directoryUri: pathToUri(dir) } : { granted: false as const };
  },
  /** The entries of a folder as URIs. */
  async readDirectoryAsync(dirUri: string): Promise<string[]> {
    const dir = uriToPath(dirUri).replace(/\/+$/, '');
    const names = await callAsync<string[]>('list', { p: dir });
    return Promise.all(
      names.map(async (name) => {
        const uri = pathToUri(`${dir}/${name}`);
        // The scanner takes a name that ends like ".ext" for a file and never
        // opens it. "Mr.Big" and "Vol.1" are folders, and a folder is marked
        // with a trailing slash, which has no extension to mistake.
        if (LOOKS_LIKE_FILE.test(name) && !AUDIO_NAME.test(name)) {
          const st = await stat(`${dir}/${name}`);
          if (st.isDir) return `${uri}/`;
        }
        return uri;
      }),
    );
  },
  async createFileAsync(dirUri: string, name: string, _mime: string): Promise<string> {
    const path = `${uriToPath(dirUri).replace(/\/+$/, '')}/${name}`;
    await callAsync('write', { p: path }, '');
    return pathToUri(path);
  },
};
