// Resonus Desktop: Metro settings for the web platform, which is what Tauri
// shows. metro.config.js calls applyDesktop() at the end, so upstream's config
// only gains one line and merges stay easy.
const path = require('path');

const shims = path.resolve(__dirname, 'shims');

// Packages that need a phone, replaced by shims on web (see desktop/shims/).
const aliases = {
  // The app's entry (index.js): boot code runs before anything else.
  'expo-router/entry': path.join(shims, 'entry.ts'),
  // expo-sqlite's web build needs OPFS, which the WebView lacks: Rust SQLite.
  'expo-sqlite': path.join(shims, 'expo-sqlite.ts'),
  // The app's audio engine: libmpv in Rust instead of the patched expo-audio.
  'expo-audio': path.join(shims, 'expo-audio.ts'),
  // WebCrypto has no MD5, which Subsonic logins need.
  'expo-crypto': path.join(shims, 'expo-crypto.ts'),
  // "The music on the phone" is the Music folder.
  'expo-media-library/legacy': path.join(shims, 'expo-media-library-legacy.ts'),
  'expo-file-system': path.join(shims, 'expo-file-system', 'index.ts'),
  'expo-file-system/legacy': path.join(shims, 'expo-file-system', 'legacy.ts'),
};

// Components the desktop draws in its own, lighter way (see desktop/overrides/):
// wherever the app imports the first, it gets the second.
const root = path.resolve(__dirname, '..');
const rnw = path.dirname(require.resolve('react-native-web/package.json', { paths: [root] }));
const overrides = new Map([
  ...['PlayingBars', 'MarqueeText', 'KaraokeWords'].map((name) => [
    path.join(root, 'src/components', `${name}.tsx`),
    path.join(__dirname, 'overrides', `${name}.tsx`),
  ]),
  // React Native Web's own, where a desktop window needs something else.
  ...['Switch.tsx', 'Share.ts', 'useWindowDimensions.ts'].map((file) => [
    path.join(rnw, 'dist/exports', path.parse(file).name, 'index.js'),
    path.join(shims, file),
  ]),
]);

// Only when building for the desktop app (RESONUS_DESKTOP=1, set by the
// desktop:* scripts), so an Android or plain web build is exactly upstream's.
function applyDesktop(config) {
  if (!process.env.RESONUS_DESKTOP) return config;

  // expo-sqlite's web build loads wa-sqlite.wasm, which Metro only bundles when
  // .wasm is an asset extension.
  if (!config.resolver.assetExts.includes('wasm')) {
    config.resolver.assetExts.push('wasm');
  }

  // Cargo's build output is gigabytes of files Metro should never crawl.
  config.resolver.blockList = [].concat(config.resolver.blockList || [], [
    /desktop[/\\]src-tauri[/\\]target[/\\].*/,
    /dist-desktop[/\\].*/,
  ]);

  const resolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    // expo-modules-core's own lookup of native modules (always empty on web).
    if (
      platform === 'web' &&
      moduleName === './requireNativeModule' &&
      /expo-modules-core/.test(context.originModulePath)
    ) {
      return { type: 'sourceFile', filePath: path.join(shims, 'require-native-module.ts') };
    }
    if (platform === 'web' && aliases[moduleName]) {
      return { type: 'sourceFile', filePath: aliases[moduleName] };
    }
    const found = resolveRequest
      ? resolveRequest(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform);
    const override = platform === 'web' && found.type === 'sourceFile' && overrides.get(found.filePath);
    // (Unless it is the replacement asking for the original.)
    return override && override !== context.originModulePath ? { type: 'sourceFile', filePath: override } : found;
  };
  return config;
}

module.exports = { applyDesktop };
