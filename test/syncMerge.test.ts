import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Song } from '../src/api/subsonic';
import { mergeLogs } from '../src/lib/djMix';

const song = (id: string) => ({ id, title: id }) as Song;

test('a song played on two devices is one entry with both histories', () => {
  const got = mergeLogs([
    [{ song: song('a'), hours: [9], last: 1, skips: 2 }],
    [{ song: song('a'), hours: [21], last: 5 }, { song: song('b'), hours: [], last: 2 }],
  ]);
  assert.deepEqual(got.map((e) => [e.song.id, e.hours, e.last, e.skips]), [
    ['a', [9, 21], 5, 2],
    ['b', [], 2, undefined],
  ]);
});
