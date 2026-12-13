import { MINUTE, eventsOf, request, setup } from '../support.mjs';
import { alone, command, short } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('TC-short-runs-beside-heavy-06 list, list --json and the history name the short and the alone places', async () => {
  const parts = setup();
  const { dir, queue } = parts;
  const h1 = queue.enqueue(request('H1', { minutes: 30 }));
  const s1 = queue.enqueue(short('S1'));
  const h2 = queue.enqueue(request('H2', { minutes: 20 }));
  const l = queue.enqueue(alone('L'));
  queue.enqueue(short('S2'));

  const lines = (await command(['list'], parts)).out.split('\n');
  assert.deepEqual(lines.map((line) => line.split('  ')[3]), ['exclusive', 'short', 'exclusive', 'alone', 'short']);

  const rows = JSON.parse((await command(['list', '--json'], parts)).out);
  assert.deepEqual(rows.map((row) => [row.holder, row.exclusive, row.short, row.alone, row.waitMs]), [
    ['H1', true, undefined, undefined, null],
    ['S1', false, true, undefined, null],
    ['H2', true, undefined, undefined, 30 * MINUTE],
    ['L', true, undefined, true, 50 * MINUTE],
    ['S2', false, true, undefined, 3 * MINUTE],
  ]);

  for (const place of [s1, h1, h2]) queue.release(place.key);
  queue.release(readKey(rows, 'S2'));
  queue.release(l.key);
  const kinds = (key) => eventsOf(dir, key).map((line) => [line.event, line.exclusive, line.short, line.alone]);
  assert.deepEqual(kinds(s1.key), [['joined', false, true, undefined], ['admitted', false, true, undefined], ['ended', false, true, undefined]]);
  assert.deepEqual(kinds(l.key), [['joined', true, undefined, true], ['admitted', true, undefined, true], ['ended', true, undefined, true]]);
  assert.deepEqual(eventsOf(dir, h1.key).map((line) => ['short' in line, 'alone' in line]), [[false, false], [false, false], [false, false]]);
});

const readKey = (rows, holder) => rows.find((row) => row.holder === holder).key;
