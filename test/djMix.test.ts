import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Song } from '@/api/subsonic';
import { DJ_LENGTH, djMix } from '@/lib/djMix';

const song = (id: string) => ({ id, title: id }) as Song;
const songs = (p: string, n: number) => Array.from({ length: n }, (_, i) => song(`${p}${i}`));
const now = new Date(2026, 11, 24, 23, 30);
const day = 86_400_000;

test('a song habitual at this hour is in the first block, across midnight', () => {
  const log = [{ song: song('habit'), hours: [0, 22], last: now.getTime() - day }];
  const mix = djMix({ log, favourites: songs('f', 40), fresh: songs('n', 40) }, now);
  assert.equal(mix[0].id, 'habit');
  assert.equal(mix.length, DJ_LENGTH);
  assert.equal(new Set(mix.map((s) => s.id)).size, DJ_LENGTH);
});

test('what was just played rests, and new songs are ones not heard', () => {
  const log = [{ song: song('f0'), hours: [23], last: now.getTime() - 1000 }];
  const mix = djMix({ log, favourites: songs('f', 40), fresh: [song('f0'), ...songs('n', 40)] }, now);
  assert.ok(!mix.some((s) => s.id === 'f0'));
  assert.ok(mix.some((s) => s.id.startsWith('n')));
});

test('a tiny library still plays, and an empty one gives nothing', () => {
  assert.equal(djMix({ log: [], favourites: [], fresh: songs('n', 3) }, now).length, 3);
  assert.equal(djMix({ log: [], favourites: [], fresh: [] }, now).length, 0);
});

test('a song skipped twice stays out, also from a tiny library', () => {
  const log = [{ song: song('n0'), hours: [], last: now.getTime() - day, skips: 2 }];
  const mix = djMix({ log, favourites: [], fresh: songs('n', 3) }, now);
  assert.deepEqual(mix.map((s) => s.id).sort(), ['n1', 'n2']);
});
