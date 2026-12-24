import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Song } from '../src/api/subsonic';
import { AUTOMIX_FADE, fadeFor, orderByTempo } from '../src/lib/automix';

const song = (id: string, more: Partial<Song> = {}) => ({ id, title: id, ...more }) as Song;

test('chains near tempos and leaves untagged songs in place', () => {
  const got = orderByTempo([song('a', { bpm: 90 }), song('b', { bpm: 140 }), song('n'), song('c', { bpm: 178 }), song('d', { bpm: 100 })]);
  assert.deepEqual(got.map((s) => s.id), ['a', 'c', 'n', 'd', 'b']);
});

test('fades only when asked, and not inside an album in order', () => {
  const one = song('1', { albumId: 'x', track: 1 });
  const two = song('2', { albumId: 'x', track: 2 });
  assert.equal(fadeFor({ crossfadeSec: 0, automix: false }, one, two), 0);
  assert.equal(fadeFor({ crossfadeSec: 0, automix: true }, one, two), 0);
  assert.equal(fadeFor({ crossfadeSec: 0, automix: true }, two, one), AUTOMIX_FADE);
  assert.equal(fadeFor({ crossfadeSec: 3, automix: true }, one, two), 3);
});
