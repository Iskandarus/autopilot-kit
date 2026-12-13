import { fillMonths, line, monthsOnDisk, text, world } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

test('TC-monthly-history-02 the first write of a seventh month deletes the oldest one and keeps the rest byte for byte', () => {
  const place = world('2026-12-13T00:10:00.000Z');
  const filled = fillMonths(place, MONTHS);
  const first = line('2026-12-13T00:10:00.000Z');
  place.store.log([first]);
  const { '2026-06': swept, ...kept } = filled;
  assert.deepEqual(place.files(), ['.split.json', ...Object.keys(kept).map((month) => `${month}.jsonl`), '2026-12.jsonl']);
  assert.deepEqual(monthsOnDisk(place, Object.keys(kept)), kept);
  assert.equal(place.month('2026-12'), text(first));

  place.write('2026-06.jsonl', swept);
  place.set('2026-12-13T23:59:59.000Z');
  const second = line('2026-12-13T23:59:59.000Z');
  place.store.log([second]);
  assert.deepEqual(monthsOnDisk(place, MONTHS), filled);
  assert.equal(place.month('2026-12'), text(first, second));
});

test('TC-monthly-history-02 a sweep already done on the day deletes nothing although seven files are there', () => {
  const place = world('2026-12-13T00:10:00.000Z');
  const filled = fillMonths(place, [...MONTHS, '2026-12']);
  place.write('.split.json', JSON.stringify({ offset: 0, month: null, day: '2026-12-13' }));
  const added = line('2026-12-13T00:10:00.000Z');
  place.store.log([added]);
  const { '2026-12': latest, ...earlier } = filled;
  assert.deepEqual(monthsOnDisk(place, MONTHS), earlier);
  assert.equal(place.month('2026-12'), latest + text(added));
});

test('TC-monthly-history-02 a file that is no month stays, and counts for none', () => {
  const place = world('2026-12-13T00:10:00.000Z');
  fillMonths(place, MONTHS);
  const others = ['notes.txt', '2025-13.jsonl', '2025-01.jsonl.bak'];
  for (const name of others) place.write(name, 'mine');
  place.store.log([line('2026-12-13T00:10:00.000Z')]);
  assert.deepEqual(place.files().filter((name) => others.includes(name)), others.toSorted());
  assert.equal(place.month('2026-06'), null);
  assert.notEqual(place.month('2026-07'), null);
});

test('TC-monthly-history-03 a clock that jumped more than a year ahead costs the oldest month alone', () => {
  const months = [...MONTHS.slice(1), '2026-12'];
  const place = world('2028-01-01T08:00:00.000Z');
  const filled = fillMonths(place, months);
  for (const day of ['2028-01-01', '2028-01-02', '2028-01-03']) {
    place.set(`${day}T08:00:00.000Z`);
    place.store.log([line(`${day}T08:00:00.000Z`)]);
    place.store.log([line(`${day}T09:00:00.000Z`)]);
  }
  const { '2026-07': swept, ...kept } = filled;
  assert.equal(place.month('2026-07'), null);
  assert.deepEqual(monthsOnDisk(place, Object.keys(kept)), kept);
  assert.deepEqual(place.files(), ['.split.json', ...Object.keys(kept).map((month) => `${month}.jsonl`), '2028-01.jsonl']);
});
