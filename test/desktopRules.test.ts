import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { comboOf } from '../desktop/runtime/keys';
import { matches, pick, type Rules } from '../desktop/runtime/smartRules';
import { addListen, summarise, type Month } from '../desktop/runtime/statsSum';

const now = Date.parse('2026-12-23T00:00:00Z');
const rules = (r: Partial<Rules>): Rules => ({ order: 'oldest', limit: 10, ...r });

describe('smart playlist rules', () => {
  it('not played in 3 months includes what was never played', () => {
    const r = rules({ notPlayedMonths: 3 });
    assert.equal(matches({}, r, now), true);
    assert.equal(matches({ played: '2026-08-01T00:00:00Z' }, r, now), true);
    assert.equal(matches({ played: '2026-12-01T00:00:00Z' }, r, now), false);
  });
  it('combines rules and ignores empty ones', () => {
    const r = rules({ favorite: true, genre: 'rock', minRating: 0, yearTo: 2000 });
    assert.equal(matches({ starred: 'x', genre: 'Hard Rock', year: 1998 }, r, now), true);
    assert.equal(matches({ genre: 'Rock', year: 1998 }, r, now), false);
    assert.equal(matches({ starred: 'x', genre: 'Rock' }, r, now), false);
  });
  it('orders and cuts to the limit', () => {
    const songs = [{ playCount: 1 }, { playCount: 9 }, { playCount: 5 }];
    assert.deepEqual(pick(songs, rules({ order: 'most', limit: 2 }), now), [{ playCount: 9 }, { playCount: 5 }]);
  });
});

describe('listening stats', () => {
  it('adds months together and ranks by listens', () => {
    const song = { title: 'A', artist: 'X' };
    let m: Month = addListen({}, '1', song, 100);
    m = addListen(m, '1', song, 100);
    const other = addListen(addListen({}, '2', { title: 'B', artist: 'X' }, 50), '1', song, 100);
    const s = summarise([m, other]);
    assert.equal(s.plays, 4);
    assert.equal(s.sec, 350);
    assert.deepEqual(s.songs.map((x) => [x.id, x.plays]), [['1', 3], ['2', 1]]);
    assert.deepEqual(s.artists, [{ name: 'X', plays: 4, sec: 350 }]);
  });
});

describe('hotkey capture', () => {
  const press = (p: Partial<Parameters<typeof comboOf>[0]>) =>
    comboOf({ key: '', code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...p });
  it('names combinations the way the engine reads them', () => {
    assert.equal(press({ key: 'p', code: 'KeyP', ctrlKey: true, altKey: true }), 'Ctrl+Alt+P');
    assert.equal(press({ key: 'ArrowUp', code: 'ArrowUp', metaKey: true }), 'Meta+Up');
    assert.equal(press({ key: '!', code: 'Digit1', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+1');
    assert.equal(press({ key: 'F9', code: 'F9' }), 'F9');
  });
  it('refuses a bare key and modifiers alone', () => {
    assert.equal(press({ key: 'p', code: 'KeyP' }), null);
    assert.equal(press({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), null);
  });
});
