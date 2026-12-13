import { line, text, world } from './support.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const LOG_LINES = fileURLToPath(new URL('./writers/log-lines.mjs', import.meta.url));

test('TC-monthly-history-01 a line goes to the file of its month in UTC and the store reads both months in order', () => {
  const place = world('2026-12-31T23:59:59.000Z');
  const a = line('2026-12-31T23:59:59.000Z', 'A');
  const b = line('2027-01-01T00:00:01.000Z', 'B');
  place.store.log([a]);
  place.set(b.at);
  place.store.log([b]);
  assert.equal(place.month('2026-12'), text(a));
  assert.equal(place.month('2027-01'), text(b));
  assert.equal(place.single(), null);
  assert.deepEqual(place.files(), ['.split.json', '2026-12.jsonl', '2027-01.jsonl']);
  assert.deepEqual(place.store.history(), [a, b]);
});

test('TC-monthly-history-04 four processes that log 50 lines each at once lose and double none', async () => {
  const at = '2026-01-15T12:00:00.000Z';
  const place = world(at);
  const names = ['p1', 'p2', 'p3', 'p4'];
  const codes = await Promise.all(names.map(async (name) => {
    const child = spawn(process.execPath, [LOG_LINES, place.dir, name, at], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
    return (await once(child, 'exit'))[0];
  }));
  assert.deepEqual(codes, [0, 0, 0, 0]);
  const rows = place.month('2026-01').split('\n');
  assert.equal(rows.pop(), '');
  assert.equal(rows.length, 200);
  const keys = rows.map((row) => JSON.parse(row).key);
  assert.deepEqual(keys.toSorted(), names.flatMap((name) => Array.from({ length: 50 }, (_, index) => `${name}-${index}`)).sort());
  assert.deepEqual(place.files(), ['.split.json', '2026-01.jsonl']);
});

test('a line after one a stopped writer left half written starts on a line of its own', () => {
  const place = world('2026-12-13T10:00:00.000Z');
  const [a, b] = [line('2026-12-13T09:00:00.000Z', 'A'), line('2026-12-13T10:00:00.000Z', 'B')];
  place.write('2026-12.jsonl', `${text(a)}{"at":"2026-12-13T09:30`);
  place.store.log([b]);
  assert.equal(place.month('2026-12'), `${text(a)}{"at":"2026-12-13T09:30\n${text(b)}`);
  assert.deepEqual(place.store.history(), [a, b]);
});
