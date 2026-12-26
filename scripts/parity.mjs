/**
 * Is everything the original Resonus has still here? Compares this version with
 * the Resonus release inside it and fails on anything missing that is not in
 * ACCEPTED, with the reason. Run by update.sh and release.sh.
 *
 *   node scripts/parity.mjs [ref]     (the newest Resonus release merged, if none)
 *
 * It sees what the code says, not what the screen shows: SOP.md has the rest.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const ref = process.argv[2] ??
  git('tag', '--merged', 'HEAD', '-l', 'v[0-9]*', '--sort=-v:refname').split('\n').find((t) => /^v[0-9.]+$/.test(t));
if (!ref) throw new Error('No Resonus release is merged here.');
const theirs = (f) => git('show', `${ref}:${f}`);
const ours = (f) => readFileSync(f, 'utf8');

/** Not here on purpose. Every line says why; a new one is a decision, not a way past the check. */
const ACCEPTED = {
  row: {
    swipeAction: 'swiping is for a finger: the same actions are in the right-click menu',
    swipeLeftAction: 'as above', swipeable: 'as above',
    language: 'dates of episodes, which use the original row',
    showSongDuration: 'the length has a column of its own, always there',
    selecting: 'the original row is used while picking', selected: 'as above', grip: 'as above', dragHold: 'as above',
    episode: 'the original row is used for episodes',
  },
  bar: {
    marqueeTitles: 'the bar has room for the title; the full player scrolls it',
    miniPlayerButtons: 'the bar has every button at once', miniPlayerProgress: 'it has a seek bar',
    miniPlayerColorBackground: 'the look of the floating phone player', miniPlayerPills: 'as above',
  },
  list: { wideCover: 'drawn as the square cover (phoneWideCover)' },
  native: {
    ApkInstall: 'Android updates', AppLocale: 'Android settings', AudioRoute: 'Android outputs; the computer has its own list',
    BatteryOpt: 'Android', CarAuto: 'Android Auto', CastMedia: 'GAP: no Chromecast, Google\'s library is Android only; UPnP speakers work',
    CoverClip: 'iOS only', HomeWidget: 'Android widget', LocalHttp: 'GAP: songs stored on this computer cannot be cast to a speaker, only the server\'s',
    MaterialYou: 'Android colors', RadioArt: 'makes a file of the radio\'s picture; the card draws the same one live', SafTree: 'Android folders',
    AlacDecoder: 'mpv plays it', BackgroundBeat: 'Android background',
  },
};

const problems = [];
const missing = (what, names, accepted = {}) => {
  for (const n of new Set(names)) if (!(n in accepted)) problems.push(`${what}: ${n}`);
};

// Files: a screen, a component or a setting's code that is gone.
missing('file gone', git('diff', '--name-only', '--diff-filter=D', ref, '--', 'src', 'modules', 'assets', 'plugins', ':!*.icon/*').split('\n').filter(Boolean));

// Every setting, by its place, and every text.
const settings = (code) => [...code.matchAll(/"label": "(.*?)",\s*"screen": "(.*?)"/g)].map((m) => `${m[2]} › ${m[1]}`);
const have = new Set(settings(ours('src/lib/settingsIndex.generated.ts')));
missing('setting gone', settings(theirs('src/lib/settingsIndex.generated.ts')).filter((s) => !have.has(s)));
const texts = JSON.parse(ours('src/i18n/locales/en.json'));
missing('text gone', Object.keys(JSON.parse(theirs('src/i18n/locales/en.json'))).filter((k) => !(k in texts)));

// What the desktop draws itself has to answer to what the original's does.
const reads = (code) => [...code.matchAll(/useSettings\(\s*\(s\) =>\s*s\.(\w+)/g)].map((m) => m[1]);
const props = (code) => [...(code.match(/^(?:export )?interface Props \{\n([\s\S]*?)^\}/m)?.[1] ?? '').matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
const lacks = (code) => (name) => !new RegExp(`\\b${name}\\b`).test(code);
const row = theirs('src/components/TrackRow.tsx');
missing('desktop song row ignores', [...props(row), ...reads(row)].filter(lacks(ours('desktop/shell/DesktopRow.tsx'))), ACCEPTED.row);
missing('desktop player bar ignores', reads(theirs('src/components/MiniPlayer.tsx')).filter(lacks(ours('desktop/shell/PlayerBar.tsx'))), ACCEPTED.bar);
// A header is new props on the list page: those its phone header draws and ours is not given.
const page = theirs('src/components/TrackListView.tsx');
const header = page.slice(page.indexOf('const listHeader ='), page.indexOf('return (\n    <View style={styles.root}>'));
if (header.length < 500) problems.push('TrackListView.tsx: its header was not found, look at this script');
const given = ours('src/components/TrackListView.tsx').match(/<DesktopListHeader[\s\S]*?\n {4}\/>/)?.[0] ?? '';
missing('desktop list header is not given', props(page).filter((p) => !lacks(header)(p)).filter(lacks(given)), ACCEPTED.list);

// Native modules with neither a stand-in nor a reason.
const names = git('grep', '-lE', 'equire(Optional)?NativeModule', ref, '--', 'src', 'modules').split('\n').filter(Boolean)
  .flatMap((f) => [...theirs(f.slice(ref.length + 1)).matchAll(/NativeModule(?:<[\s\S]{0,4000}?>)?\(\s*['"](\w+)['"]/g)].map((m) => m[1]));
if (names.length < 10) problems.push('native modules: too few were found, look at this script');
const shims = ours('desktop/shims/native-modules.ts');
missing('native module without a stand-in', names.filter((n) => !shims.includes(`registry.${n}`)), ACCEPTED.native);

if (problems.length) {
  console.log(`Missing from Resonus ${ref}:\n${problems.map((p) => `  ✗ ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`Everything in Resonus ${ref} is here ✓`);
