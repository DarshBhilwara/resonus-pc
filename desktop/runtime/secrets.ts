/**
 * The logins, kept by the computer's keyring instead of the web view's storage
 * (src-tauri/src/secrets.rs). Imported by the app's `lib/storage.ts`, so it
 * imports nothing of the app's.
 */
import { invoke } from '@tauri-apps/api/core';

const KEYS = new Set(['resonus.auth', 'resonus.profiles']);
const inWindow = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isSecret = (key: string) => inWindow && KEYS.has(key);

export async function getSecret(key: string): Promise<string | null> {
  // From before the keyring: moved there, and only then removed.
  const old = localStorage.getItem(key);
  if (old !== null) {
    await setSecret(key, old);
    return old;
  }
  return invoke<string | null>('secret_get', { key });
}

export async function setSecret(key: string, value: string): Promise<void> {
  await invoke('secret_set', { key, value });
  localStorage.removeItem(key);
}

export async function deleteSecret(key: string): Promise<void> {
  await invoke('secret_delete', { key });
  localStorage.removeItem(key);
}
