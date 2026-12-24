import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Song } from '../src/api/subsonic';
import { blendMix } from '../src/lib/blendMix';

const songs = (who: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `${who}${i}`, title: `${who}${i}`, artist: who }) as Song);

test('takes turns, and a song both have comes once', () => {
  const shared = { id: 'x', title: 'Same', artist: 'A' } as Song;
  const got = blendMix([[shared, ...songs('a', 3)], [{ ...shared, id: 'y' }, ...songs('b', 30)]]);
  assert.equal(got.filter((s) => s.title === 'Same').length, 1);
  assert.equal(got.length, 34);
  assert.ok(got.slice(0, 8).some((s) => s.artist === 'a'));
});

test('stops at its length', () => {
  assert.equal(blendMix([songs('a', 90), songs('b', 90)]).length, 40);
});
