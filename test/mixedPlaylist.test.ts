import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readComment, removeAt, weaveIn, writeComment, type Guest } from '../src/lib/mixedPlaylist';

test('the note keeps the description and comes back as written', () => {
  const guests: Guest[] = [[1, '~abc'], [3, '~def']];
  assert.deepEqual(readComment(writeComment('road trip\nsummer', guests)), { text: 'road trip\nsummer', guests });
  assert.equal(writeComment('plain', []), 'plain');
  assert.deepEqual(readComment('resonus:mixed nonsense'), { text: 'resonus:mixed nonsense', guests: [] });
});

test('guest songs stand where they were noted, past the end at the end', () => {
  assert.deepEqual(weaveIn(['a', 'c'], [{ at: 1, song: 'B' }, { at: 9, song: 'Z' }]), ['a', 'B', 'c', 'Z']);
});

test('removing by place in the mixed list', () => {
  const guests: Guest[] = [[1, 'B'], [3, 'D']];
  // a B c D
  assert.deepEqual(removeAt(guests, 2, 2), { guests: [[1, 'B'], [2, 'D']], own: 1 });
  assert.deepEqual(removeAt(guests, 1, 2), { guests: [[2, 'D']], own: null });
  // One noted past the end stands last.
  assert.deepEqual(removeAt([[9, 'Z']], 1, 1), { guests: [], own: null });
});
