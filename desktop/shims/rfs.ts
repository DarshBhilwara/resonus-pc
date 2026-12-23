/**
 * Bridge to the Rust side of Resonus Desktop (desktop/src-tauri/src/fs.rs).
 *
 * Short operations go through the `rfs://` protocol so they can be called
 * synchronously (the newer expo-file-system API is synchronous). Anything that
 * takes a while is an `invoke` command with events.
 */

declare global {
  interface Window {
    __RESONUS__?: { documentDir: string; cacheDir: string; musicDir?: string | null };
  }
}

/** WebView2 on Windows serves an app's own protocol over http. */
export const BASE =
  typeof navigator !== 'undefined' && navigator.userAgent.includes('Windows') ? 'http://rfs.localhost/' : 'rfs://localhost/';

type Params = Record<string, string | number | boolean>;

function url(op: string, params: Params): string {
  const qs = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'boolean' ? (v ? 1 : 0) : v)}`)
    .join('&');
  return `${BASE}${op}${qs ? `?${qs}` : ''}`;
}

export class RfsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Synchronous call. Throws `RfsError` on any non-200 answer. */
export function callSync<T = unknown>(
  op: string,
  params: Params,
  body?: string | Uint8Array,
): T {
  const x = new XMLHttpRequest();
  x.open(body === undefined ? 'GET' : 'POST', url(op, params), false);
  x.send((body ?? null) as XMLHttpRequestBodyInit | null);
  if (x.status !== 200) throw new RfsError(x.responseText || `rfs ${op} failed`, x.status);
  const type = x.getResponseHeader('Content-Type') ?? '';
  return (type.startsWith('application/json') ? JSON.parse(x.responseText) : x.responseText) as T;
}

/** Asynchronous call that returns the raw response, for reads. */
export async function fetchRaw(op: string, params: Params): Promise<Response> {
  const res = await fetch(url(op, params));
  if (!res.ok) throw new RfsError((await res.text()) || `rfs ${op} failed`, res.status);
  return res;
}

export async function callAsync<T = unknown>(
  op: string,
  params: Params,
  body?: string | Uint8Array,
): Promise<T> {
  const res = await fetch(url(op, params), {
    method: body === undefined ? 'GET' : 'POST',
    body: body as BodyInit | undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new RfsError(text || `rfs ${op} failed`, res.status);
  return (res.headers.get('Content-Type')?.startsWith('application/json')
    ? JSON.parse(text)
    : text) as T;
}

// ── Paths and URIs ──────────────────────────────────────────────────────────

const dirs = (typeof window !== 'undefined' && window.__RESONUS__) || {
  // Opened in a plain browser (no Tauri): nothing works, but nothing crashes.
  documentDir: '/tmp/resonus-doc/',
  cacheDir: '/tmp/resonus-cache/',
};

export const documentPath = dirs.documentDir;
export const cachePath = dirs.cacheDir;

/** file:///home/x/a%20b -> /home/x/a b. Plain paths pass through. */
export function uriToPath(uri: string): string {
  if (!uri.startsWith('file://')) return uri;
  // file:///C:/… is C:/… on Windows.
  const rest = uri.slice('file://'.length).replace(/^\/(?=[A-Za-z](:|%3A))/, '');
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

/** /home/x/a b -> file:///home/x/a%20b */
export function pathToUri(path: string): string {
  const encoded = path
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  // A Windows path starts with its drive, which stays as it is.
  return /^[A-Za-z]:/.test(path) ? `file:///${encoded.replace('%3A', ':')}` : `file://${encoded}`;
}

export type StatResult = {
  exists: boolean;
  isDir: boolean;
  size: number;
  mtime: number;
};

export const statSync = (path: string) => callSync<StatResult>('stat', { p: path });
export const stat = (path: string) => callAsync<StatResult>('stat', { p: path });

// ── Bytes <-> base64 ────────────────────────────────────────────────────────

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ── Downloads ───────────────────────────────────────────────────────────────

export type DownloadProgress = { written: number; total: number };

let nextId = 0;

/** Runs a download in Rust. Resolves with `undefined` when it was cancelled. */
export function startDownload(
  fileUri: string,
  from: string,
  headers: Record<string, string>,
  onProgress?: (p: DownloadProgress) => void,
) {
  const id = `dl${++nextId}`;
  let unlisten: (() => void) | undefined;

  const done = (async () => {
    const [{ invoke }, { listen }] = await Promise.all([
      import('@tauri-apps/api/core'),
      import('@tauri-apps/api/event'),
    ]);
    if (onProgress) {
      unlisten = await listen<{ id: string; written: number; total: number }>(
        'fs-download-progress',
        (e) => {
          if (e.payload.id === id) onProgress(e.payload);
        },
      );
    }
    try {
      return await invoke<{ status: number; headers: Record<string, string> }>('fs_download', {
        id,
        url: from,
        dest: uriToPath(fileUri),
        headers,
      });
    } catch (e) {
      if (String(e) === 'cancelled') return undefined;
      throw e instanceof Error ? e : new Error(String(e));
    } finally {
      unlisten?.();
    }
  })();

  const cancel = async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('fs_download_cancel', { id });
  };
  return { done, cancel };
}
