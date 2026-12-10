/**
 * Pictures from files, for the page.
 *
 * The app shows a cover it extracted from a song, or one it downloaded, by its
 * `file://` address. A page served from tauri://localhost may not load those
 * (WebKit treats file: as another origin), so an image whose source is a file
 * is pointed at the app's own file bridge instead (see fs.rs, op "read").
 *
 * Done where the address reaches the page, on `src`, so it does not matter
 * which component drew the image.
 */
import { uriToPath } from './rfs';

const inWebview = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function viaBridge(src: string): string {
  if (!src.startsWith('file://')) return src;
  return `rfs://localhost/read?p=${encodeURIComponent(uriToPath(src))}`;
}

if (inWebview) {
  const set = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name: string, value: string) {
    if (this instanceof HTMLImageElement && (name === 'src' || name === 'srcset')) {
      value = name === 'src' ? viaBridge(String(value)) : String(value).replace(/file:\/\/[^\s,]+/g, viaBridge);
    }
    return set.call(this, name, value);
  };
  // `img.src = ...`, which is what `new Image()` preloading does.
  const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  if (desc?.set) {
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...desc,
      set(value: string) {
        desc.set!.call(this, viaBridge(String(value)));
      },
    });
  }
}
