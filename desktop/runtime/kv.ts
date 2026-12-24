/**
 * What the extras keep, readable at once: the webview's storage on the
 * computer, a file per key on the phone.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

const web = Platform.OS === 'web';

const dir = () => new Directory(Paths.document, 'extras');
const file = (key: string) => new File(dir(), encodeURIComponent(key));

export function read(key: string): string | null {
  if (web) return localStorage.getItem(key);
  const f = file(key);
  return f.exists ? f.textSync() : null;
}

export function write(key: string, value: string): void {
  if (web) return localStorage.setItem(key, value);
  dir().create({ intermediates: true, idempotent: true });
  const f = file(key);
  if (!f.exists) f.create();
  f.write(value);
}

export function remove(key: string): void {
  if (web) return localStorage.removeItem(key);
  const f = file(key);
  if (f.exists) f.delete();
}

export function keys(prefix: string): string[] {
  const all = web
    ? Object.keys(localStorage)
    : dir().exists
      ? dir()
          .list()
          .map((f) => decodeURIComponent(f.name))
      : [];
  return all.filter((k) => k.startsWith(prefix));
}
