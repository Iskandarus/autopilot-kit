import { request, settled, turns } from '../support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { line, text, world } from './support.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { openStore } from '../../../resources/store.mjs';

/** The queue of a fresh folder on a stepped clock that stands at `at`, with its own store on the same clock. */
function queueAt(at) {
  const place = world(at);
  const clock = fakeClock({ stepped: true });
  clock.wait(Date.parse(at));
  const store = openStore(place.dir, { now: clock.now });
  return { place, clock, store, queue: openQueue({ dir: place.dir, store, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null }) };
}

const namesOf = (store, key) => store.history().filter((row) => row.key === key).map((row) => row.event);

test('TC-monthly-history-06 a place whose lines lie in two months and one still in the single file are both found, each line once', async () => {
  const { place, clock, store, queue } = queueAt('2026-11-30T23:59:50.000Z');
  const a = queue.enqueue(request('A', { pid: 3001, minutes: 600 }));
  const b = queue.enqueue(request('B', { pid: 3002 }));
  const c = queue.enqueue(request('C', { pid: 3003 }));
  const [bWait, cWait] = [settled(queue.wait(b.key)), settled(queue.wait(c.key))];
  await turns(3);

  const month = join(place.folder, '2026-11.jsonl');
  const rows = place.month('2026-11').split('\n').filter(Boolean);
  writeFileSync(month, `${rows.filter((row) => JSON.parse(row).key !== c.key).join('\n')}\n`);
  place.append(`${rows.find((row) => JSON.parse(row).key === c.key)}\n`);
  const stateFile = join(place.dir, 'resources-in-use.json');
  writeFileSync(stateFile, JSON.stringify(JSON.parse(readFileSync(stateFile, 'utf8')).filter((entry) => entry.key !== c.key)));
  clock.advance(5000);
  queue.heartbeat(a.key);
  await turns(3);
  assert.deepEqual(namesOf(store, c.key), ['joined', 'rejoined']);
  assert.equal(cWait.done, false);

  clock.advance(10000);
  queue.leave(b.key);
  await assert.rejects(bWait.promise, { code: 'PLACE_GONE' });
  assert.deepEqual(place.month('2026-12').split('\n').filter(Boolean).map((row) => [JSON.parse(row).at, JSON.parse(row).event, JSON.parse(row).key]), [['2026-12-01T00:00:05.000Z', 'ended', b.key]]);
  assert.deepEqual(namesOf(store, b.key), ['joined', 'ended']);
  assert.deepEqual(namesOf(store, c.key), ['joined', 'rejoined']);
  const seen = store.history().map((row) => JSON.stringify(row));
  assert.equal(new Set(seen).size, seen.length);

  queue.release(a.key);
  assert.equal((await cWait.promise).key, c.key);
  queue.release(c.key);
});

test('TC-monthly-history-06 a retry is found by the failed end of the month before and by one in the single file', () => {
  for (const inSingleFile of [false, true]) {
    const { place, clock, store, queue } = queueAt('2026-11-30T23:50:00.000Z');
    const first = queue.enqueue(request('A'));
    queue.release(first.key, 'failed');
    if (inSingleFile) {
      place.append(place.month('2026-11'));
      writeFileSync(join(place.folder, '2026-11.jsonl'), '');
    }
    clock.advance(20 * 60 * 1000);
    const again = queue.enqueue(request('A'));
    assert.equal(store.history().find((row) => row.key === again.key && row.event === 'joined').retryOf, first.key);
  }
});

test('the store reads the two newest months in the order of time, whatever the order of their lines and months a wrong clock made', () => {
  const place = world('2026-12-13T08:00:00.000Z');
  const lines = [line('2026-11-20T08:00:00.000Z'), line('2026-12-01T08:00:00.000Z'), line('2026-12-02T08:00:00.000Z')];
  place.write('2026-10.jsonl', text(line('2026-10-01T08:00:00.000Z')));
  place.write('2026-11.jsonl', text(lines[0]));
  place.write('2026-12.jsonl', text(lines[2], lines[1]));
  assert.deepEqual(place.store.history(), lines);
  const ahead = [line('2099-01-01T08:00:00.000Z'), line('2099-02-01T08:00:00.000Z')];
  place.write('2099-01.jsonl', text(ahead[0]));
  place.write('2099-02.jsonl', text(ahead[1]));
  assert.deepEqual(place.store.history(), [...lines, ...ahead]);
});
