import { request } from '../support.mjs';
import { fillMonths, line, monthsOnDisk, text, world } from './support.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';

const BUSY = ['EPERM', 'EACCES', 'EBUSY'];
const drained = [line('2026-11-30T10:00:00.000Z', 'twin'), line('2026-11-30T10:00:00.000Z', 'twin'), line('2026-12-01T10:00:00.000Z', 'd1')];
const own = (day) => line(`2026-12-${day}T08:00:00.000Z`, `own ${day}`);

/** Replaces `fs[name]` by `fault(real, ...args)` until the test ends or the answered function is called. */
function inject(t, name, fault) {
  const real = fs[name];
  const { mock } = t.mock.method(fs, name, (...args) => fault(real, ...args));
  syncBuiltinESMExports();
  const restore = () => {
    mock.restore();
    syncBuiltinESMExports();
  };
  t.after(restore);
  return restore;
}

const failure = (code, path) => Object.assign(new Error(`${code}: injected`), { code, ...(path && { path }) });

/** A world with three lines in the single file; `pauses` are the waits asked for, which only move the clock on, `errors` the lines on stderr. */
function watched(t, at = own('13').at) {
  const place = world(at);
  const pauses = [];
  const errors = [];
  const { now } = Date;
  t.mock.method(Atomics, 'wait', (array, index, value, ms) => {
    pauses.push(ms);
    return 'timed-out';
  });
  t.mock.method(Date, 'now', () => now() + pauses.reduce((sum, ms) => sum + ms, 0));
  t.mock.method(process.stderr, 'write', (chunk) => errors.push(String(chunk)) > 0);
  place.append(text(...drained));
  const logOn = (day) => {
    place.set(own(day).at);
    place.store.log([own(day)]);
  };
  return { place, pauses, errors, logOn };
}

test('a flush that fails after the bytes of a drain are written writes none of them again', (t) => {
  const { place, pauses, errors, logOn } = watched(t);
  let failed = false;
  inject(t, 'fsyncSync', (flush, fd) => {
    flush(fd);
    if (failed) return;
    failed = true;
    throw failure('EBUSY');
  });
  logOn('13');
  assert.equal(failed, true);
  assert.equal(place.month('2026-11'), text(...drained.slice(0, 2)));
  assert.equal(place.month('2026-12'), text(own('13')));
  assert.deepEqual(errors, [`resources history: the drain failed: EBUSY at ${join(place.folder, '2026-11.jsonl')}\n`]);
  assert.deepEqual(pauses, []);
  logOn('13');
  assert.equal(place.month('2026-11'), text(...drained.slice(0, 2)));
  assert.equal(place.month('2026-12'), text(own('13'), drained[2], own('13')));
  assert.equal(errors.length, 1);
});

test('a line of the queue waits for a busy month file and is never written again once its bytes are', (t) => {
  const { place, pauses, logOn } = watched(t);
  logOn('13');
  const before = place.month('2026-12');
  const month = join(place.folder, '2026-12.jsonl');
  const answers = [...BUSY];
  inject(t, 'openSync', (open, file, flags, ...rest) => {
    if (file === month && flags === 'a' && answers.length > 0) throw failure(answers.shift(), file);
    return open(file, flags, ...rest);
  });
  place.store.log([line('2026-12-13T09:00:00.000Z', 'late')]);
  assert.equal(place.month('2026-12'), before + text(line('2026-12-13T09:00:00.000Z', 'late')));
  assert.equal(pauses.length, BUSY.length);

  const last = line('2026-12-13T10:00:00.000Z', 'last');
  let written = 0;
  inject(t, 'writeSync', (write, fd, bytes, ...rest) => {
    const count = write(fd, bytes, ...rest);
    if (!bytes.includes('"last"')) return count;
    written += 1;
    throw failure('EBUSY');
  });
  assert.throws(() => place.store.log([last]), { code: 'EBUSY' });
  assert.equal(written, 1);
  assert.equal(place.month('2026-12'), before + text(line('2026-12-13T09:00:00.000Z', 'late'), last));
});

for (const code of [...BUSY, 'ENOSPC']) {
  test(`a drain whose offset cannot be written for ${code} is said once a write, waits for nothing and doubles no line`, (t) => {
    const { place, pauses, errors, logOn } = watched(t);
    const restore = inject(t, 'renameSync', (rename, from, to) => {
      if (to === place.splitFile) throw Object.assign(failure(code, from), { dest: to });
      return rename(from, to);
    });
    const said = `resources history: the drain failed: ${code} at ${place.splitFile}\n`;
    logOn('13');
    assert.deepEqual(errors, [said]);
    logOn('14');
    assert.deepEqual(errors, [said, said]);
    assert.deepEqual(pauses, []);
    assert.deepEqual(place.files(), ['2026-11.jsonl', '2026-12.jsonl']);
    restore();
    logOn('15');
    assert.equal(errors.length, 2);
    assert.equal(place.month('2026-11'), text(...drained.slice(0, 2)));
    assert.equal(place.month('2026-12'), text(drained[2], own('13'), own('14'), own('15')));
  });
}

test('a month that cannot be deleted is said in one line and waits for nothing', (t) => {
  const { place, pauses, errors, logOn } = watched(t);
  fillMonths(place, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10']);
  const oldest = join(place.folder, '2026-06.jsonl');
  const restore = inject(t, 'unlinkSync', (unlink, file) => {
    if (file === oldest) throw failure('EPERM', file);
    return unlink(file);
  });
  logOn('13');
  assert.deepEqual(errors, [`resources history: the sweep failed: EPERM at ${oldest}\n`]);
  assert.deepEqual(pauses, []);
  assert.equal(place.month('2026-12'), text(drained[2], own('13')));
  restore();
  logOn('14');
  assert.equal(place.month('2026-06'), null);
  assert.equal(errors.length, 1);
});

for (const code of ['EACCES', 'EIO']) {
  test(`an offset that cannot be read for ${code} counts as 0: a place joins and no line is doubled`, (t) => {
    const { place, pauses, errors, logOn } = watched(t);
    logOn('13');
    inject(t, 'readFileSync', (read, file, ...rest) => {
      if (file === place.splitFile) throw failure(code, file);
      return read(file, ...rest);
    });
    const queue = openQueue({ dir: place.dir, store: place.store, now: place.now, alive: () => true, watch: null });
    const { key } = queue.enqueue(request('A'));
    logOn('14');
    assert.deepEqual(place.store.history().map((row) => [row.event, row.key]), [
      ...drained.map((row) => ['probe', row.key]), ['probe', 'own 13'], ['joined', key], ['admitted', key], ['probe', 'own 14'],
    ]);
    assert.equal(place.month('2026-11'), text(...drained.slice(0, 2)));
    assert.equal(place.month('2026-12').split('\n').filter((row) => row.includes('"d1"')).length, 1);
    assert.deepEqual([pauses, errors], [[], []]);
  });
}

test('a clock years behind keeps the month it writes and the six newest', () => {
  const place = world('2020-01-15T08:00:00.000Z');
  const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
  const filled = fillMonths(place, months);
  const lines = ['15', '16'].map((day) => line(`2020-01-${day}T08:00:00.000Z`));
  for (const row of lines) {
    place.set(row.at);
    place.store.log([row]);
  }
  assert.equal(place.month('2020-01'), text(...lines));
  assert.deepEqual(monthsOnDisk(place, months), filled);
});
