/**
 * Loaded first by ./entry.ts, so it is in place before `expo/fetch` captures
 * `globalThis.fetch`.
 *
 * Requests to a server are made by Rust (tauri-plugin-http) instead of the
 * WebView: from tauri://localhost the WebView would need CORS headers that
 * Navidrome, Jellyfin and the rest do not send.
 */
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import './native-modules';
import './image-files';

const webviewFetch = globalThis.fetch.bind(globalThis);
const inWebview = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

// (Not while the static export renders pages in Node.)
if (inWebview) {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    // Only http(s) to somewhere else. The app's own bundle, the rfs protocol
    // and blob:/data: URLs stay with the WebView.
    const outside =
      /^https?:\/\//i.test(url) &&
      !url.startsWith(globalThis.location?.origin ?? '\0') &&
      // On Windows the app's own protocols, Tauri's IPC among them, are
      // http://<name>.localhost: through the plugin it would call itself.
      !/^http:\/\/[a-z]+\.localhost\//i.test(url);
    return outside ? tauriFetch(input, init) : webviewFetch(input, init);
  }) as typeof fetch;
}
