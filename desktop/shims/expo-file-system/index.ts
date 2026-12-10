/**
 * expo-file-system (the File / Directory / Paths API) for Resonus Desktop.
 *
 * The real API is synchronous, so these classes call the Rust bridge with
 * synchronous XHR (see ../rfs.ts). Only what Resonus uses is implemented.
 */
import {
  bytesToBase64,
  cachePath,
  callSync,
  documentPath,
  fetchRaw,
  pathToUri,
  startDownload,
  statSync,
  uriToPath,
} from '../rfs';

export { EncodingType } from './legacy';

export enum UploadType {
  BINARY_CONTENT = 0,
  MULTIPART = 1,
}

type Part = string | File | Directory;

/** Joins path parts the way expo does: a File or Directory contributes its URI. */
function resolveUri(parts: Part[]): string {
  const [first, ...rest] = parts.map((p) => (typeof p === 'string' ? p : p.uri));
  let out = first ?? '';
  for (const seg of rest) {
    out = `${out.replace(/\/+$/, '')}/${seg.replace(/^\/+/, '')}`;
  }
  return out;
}

const baseName = (uri: string) => decodeURIComponent(uri.replace(/\/+$/, '').split('/').pop() ?? '');

export class Paths {
  static get cache(): Directory {
    return new Directory(pathToUri(cachePath));
  }
  static get document(): Directory {
    return new Directory(pathToUri(documentPath));
  }
  static get availableDiskSpace(): number {
    return callSync<{ free: number }>('disk', { p: documentPath }).free;
  }
  static get totalDiskSpace(): number {
    return callSync<{ total: number }>('disk', { p: documentPath }).total;
  }
  static join(...parts: Part[]): string {
    return resolveUri(parts);
  }
  static basename(path: string, ext?: string): string {
    const base = baseName(path);
    return ext && base.endsWith(ext) ? base.slice(0, -ext.length) : base;
  }
  static extname(path: string): string {
    const base = baseName(path);
    const i = base.lastIndexOf('.');
    return i > 0 ? base.slice(i) : '';
  }
  static dirname(path: string): string {
    return path.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/';
  }
}

abstract class Entry {
  uri: string;
  constructor(...parts: Part[]) {
    this.uri = resolveUri(parts);
  }
  protected get path(): string {
    return uriToPath(this.uri);
  }
  get name(): string {
    return baseName(this.uri);
  }
  get parentDirectory(): Directory {
    return new Directory(Paths.dirname(this.uri));
  }
  get exists(): boolean {
    return statSync(this.path).exists;
  }
  delete(): void {
    callSync('rm', { p: this.path });
  }
}

export class File extends Entry {
  get extension(): string {
    return Paths.extname(this.uri);
  }
  /** 0 when the file is missing, where the real API gives null. */
  get size(): number {
    return statSync(this.path).size;
  }
  info() {
    const st = statSync(this.path);
    return {
      exists: st.exists,
      uri: this.uri,
      size: st.size,
      modificationTime: st.mtime,
    };
  }

  create(options?: { intermediates?: boolean; overwrite?: boolean }): void {
    if (this.exists && !options?.overwrite) throw new Error(`File already exists: ${this.uri}`);
    if (options?.intermediates) {
      callSync('mkdir', { p: Paths.dirname(this.path), intermediates: true });
    }
    callSync('write', { p: this.path }, '');
  }

  write(content: string | Uint8Array, options?: { append?: boolean }): void {
    callSync('write', { p: this.path, append: options?.append ?? false }, content);
  }

  async text(): Promise<string> {
    return (await fetchRaw('read', { p: this.path })).text();
  }
  async bytes(): Promise<Uint8Array> {
    return new Uint8Array(await (await fetchRaw('read', { p: this.path })).arrayBuffer());
  }
  async base64(): Promise<string> {
    return bytesToBase64(await this.bytes());
  }

  /** Like expo: into a Directory keeps the name, onto a File replaces it. */
  private target(dest: File | Directory): string {
    return dest instanceof Directory
      ? `${dest.uri.replace(/\/+$/, '')}/${encodeURIComponent(this.name)}`
      : dest.uri;
  }
  copy(dest: File | Directory): void {
    callSync('cp', { p: this.path, to: uriToPath(this.target(dest)) });
  }
  move(dest: File | Directory): void {
    const to = this.target(dest);
    callSync('mv', { p: this.path, to: uriToPath(to) });
    this.uri = to;
  }

  async upload(
    url: string,
    options: {
      httpMethod?: string;
      uploadType?: UploadType;
      fieldName?: string;
      mimeType?: string;
      headers?: Record<string, string>;
      parameters?: Record<string, string>;
    } = {},
  ): Promise<{ status: number; body: string; headers: Record<string, string> }> {
    const bytes = await this.bytes();
    const blob = new Blob([bytes as BlobPart], { type: options.mimeType ?? '' });
    let body: BodyInit;
    if (options.uploadType === UploadType.BINARY_CONTENT) {
      body = blob;
    } else {
      const form = new FormData();
      for (const [k, v] of Object.entries(options.parameters ?? {})) form.append(k, v);
      form.append(options.fieldName ?? 'file', blob, this.name);
      body = form;
    }
    const res = await fetch(url, {
      method: options.httpMethod ?? 'POST',
      headers: options.headers,
      body,
    });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => (headers[k] = v));
    return { status: res.status, body: await res.text(), headers };
  }

  static async downloadFileAsync(
    url: string,
    destination: File | Directory,
    options: {
      headers?: Record<string, string>;
      idempotent?: boolean;
      onProgress?: (p: { bytesWritten: number; totalBytes: number }) => void;
    } = {},
  ): Promise<File> {
    const target =
      destination instanceof Directory
        ? new File(destination, baseName(new URL(url).pathname) || 'download')
        : destination;
    const { onProgress } = options;
    const { done } = startDownload(
      target.uri,
      url,
      options.headers ?? {},
      onProgress && ((p) => onProgress({ bytesWritten: p.written, totalBytes: p.total })),
    );
    const res = await done;
    if (!res) throw new Error('Download was cancelled');
    if (res.status < 200 || res.status >= 300) {
      target.delete();
      throw new Error(`Download failed with HTTP ${res.status}`);
    }
    return target;
  }
}

export class Directory extends Entry {
  constructor(...parts: Part[]) {
    super(...parts);
    // Folder URIs end in '/' in expo.
    if (!this.uri.endsWith('/')) this.uri += '/';
  }

  get size(): number {
    return callSync<number>('dirsize', { p: this.path });
  }

  create(options?: { intermediates?: boolean; idempotent?: boolean; overwrite?: boolean }): void {
    if (options?.overwrite) this.delete();
    callSync('mkdir', {
      p: this.path,
      intermediates: options?.intermediates ?? false,
      idempotent: options?.idempotent ?? false,
    });
  }

  list(): (File | Directory)[] {
    return callSync<string[]>('list', { p: this.path }).map((name) => {
      const child = `${this.uri}${encodeURIComponent(name)}`;
      return statSync(uriToPath(child)).isDir ? new Directory(child) : new File(child);
    });
  }

  copy(dest: Directory): void {
    callSync('cp', { p: this.path, to: uriToPath(`${dest.uri}${encodeURIComponent(this.name)}`) });
  }
  move(dest: Directory): void {
    const to = `${dest.uri}${encodeURIComponent(this.name)}/`;
    callSync('mv', { p: this.path, to: uriToPath(to) });
    this.uri = to;
  }
}
