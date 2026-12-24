import assert from 'node:assert/strict';
import { test } from 'node:test';

import { discoveryPlaylists } from '../src/lib/discovery';

const list = (id: string, comment?: string, owner = 'ann', changed = '2026-12-01') =>
  ({ id, name: id, comment, owner, changed });

test('only the playlists Explo made for this listener, newest first', () => {
  const got = discoveryPlaylists(
    [
      list('old', 'Created for ann by Explo, using ListenBrainz recommendations.'),
      list('mine', 'my own'),
      list('friends', 'Imported by Explo for bob', 'bob'),
      list('new', 'Imported by Explo for ann', 'ann', '2026-12-20'),
    ],
    'ann',
  );
  assert.deepEqual(got.map((p) => p.id), ['new', 'old']);
});
