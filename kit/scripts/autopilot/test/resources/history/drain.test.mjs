import { line, text, world } from './support.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const APPEND_LINES = fileURLToPath(new URL('./writers/append-lines.mjs', import.meta.url));

const november = [line('2026-11-29T10:00:00.000Z', 'n1'), line('2026-11-30T10:00:00.000Z', 'twin'), line('2026-11-30T10:00:00.000Z', 'twin')];
const december = [line('2026-12-01T10:00:00.000Z', 'd1'), { at: '2026-12-02T10:00:00.000Z', event: 'note', resource: 'cpu', holder: 'h', since: '2026-12-01T10:00:00.000Z', outcome: 'done' }, line('2026-12-03T10:00:00.000Z', 'd3')];
const own = (day) => line(`2026-12-${day}T08:00:00.000Z`, `own ${day}`);

/** The single file of six lines over two months; `drainOn(day)` logs the day's first line and answers it. */
function sixLines() {
  const place = world('2026-12-13T08:00:00.000Z');
  place.append(text(...november, ...december));
  const drainOn = (day) => {
    place.set(own(day).at);
    place.store.log([own(day)]);
    return own(day);
  };
  return { place, drainOn };
}

test('TC-monthly-history-05 the lines of the single file reach their months in order and the file stays as it was', () => {
  const { place, drainOn } = sixLines();
  const before = place.single();
  drainOn('13');
  assert.equal(place.month('2026-11'), text(...november));
  assert.equal(place.month('2026-12'), text(...december, own('13')));
  assert.equal(place.single(), before);

  const later = [line('2026-12-13T09:00:00.000Z', 'f1'), line('2026-12-13T10:00:00.000Z', 'f2')];
  place.append(text(...later));
  place.store.log([line('2026-12-13T11:00:00.000Z', 'same day')]);
  assert.equal(place.month('2026-12'), text(...december, own('13'), line('2026-12-13T11:00:00.000Z', 'same day')));
  drainOn('14');
  assert.equal(place.month('2026-11'), text(...november));
  assert.equal(place.month('2026-12'), text(...december, own('13'), line('2026-12-13T11:00:00.000Z', 'same day'), ...later, own('14')));
  assert.equal(place.single(), before + text(...later));
});

test('TC-monthly-history-05 a drain stopped before its offset was written is repeated without doubling a line', () => {
  const { place, drainOn } = sixLines();
  const stopBeforeTheOffset = (day) => {
    const split = existsSync(place.splitFile) ? readFileSync(place.splitFile) : null;
    drainOn(day);
    if (split) writeFileSync(place.splitFile, split);
    else rmSync(place.splitFile);
  };
  const rows = () => place.store.history().map((row) => row.key ?? row.event);
  stopBeforeTheOffset('13');
  assert.deepEqual(rows(), ['n1', 'twin', 'twin', 'd1', 'note', 'd3', 'own 13']);
  drainOn('14');
  assert.equal(place.month('2026-11'), text(...november));
  assert.equal(place.month('2026-12'), text(...december, own('13'), own('14')));

  place.append(text(line('2026-12-14T09:00:00.000Z', 'f1')));
  stopBeforeTheOffset('15');
  place.append(text(line('2026-12-15T09:00:00.000Z', 'f2')));
  drainOn('16');
  assert.equal(place.month('2026-12'), text(...december, own('13'), own('14'), line('2026-12-14T09:00:00.000Z', 'f1'), own('15'), line('2026-12-15T09:00:00.000Z', 'f2'), own('16')));
});

test('TC-monthly-history-05 a drain stopped between two months adds the second one only', () => {
  const { place, drainOn } = sixLines();
  place.write('2026-11.jsonl', text(...november));
  drainOn('13');
  assert.equal(place.month('2026-11'), text(...november));
  assert.equal(place.month('2026-12'), text(...december, own('13')));
});

test('TC-monthly-history-05 a half last line is taken only once it has its line end', () => {
  const { place, drainOn } = sixLines();
  const late = text(line('2026-12-13T07:00:00.000Z', 'late'));
  place.append(late.slice(0, 40));
  drainOn('13');
  assert.equal(place.month('2026-12'), text(...december, own('13')));
  place.append(late.slice(40, -1));
  drainOn('14');
  assert.equal(place.month('2026-12'), text(...december, own('13'), own('14')));
  place.append('\n');
  drainOn('15');
  assert.equal(place.month('2026-12'), text(...december, own('13'), own('14')) + late + text(own('15')));
});

test('a line equal to one drained on an earlier day is a line of its own', () => {
  const { place, drainOn } = sixLines();
  drainOn('13');
  place.append(text(november[1]));
  drainOn('14');
  assert.equal(place.month('2026-11'), text(...november, november[1]));
});

test('a line with no time or no JSON goes unchanged to the month of the line before it', () => {
  const { place, drainOn } = sixLines();
  drainOn('13');
  const odd = '{"event":"note","text":"\u0436 no time"}\r\nnot JSON\n';
  place.append(text(line('2026-11-30T11:00:00.000Z', 'n4')) + odd);
  drainOn('14');
  assert.equal(place.month('2026-11'), text(...november, line('2026-11-30T11:00:00.000Z', 'n4')) + odd);
  assert.equal(place.store.history().filter((row) => row.text).length, 1);
});

test('a single file that is not the one drained before is read from its start', () => {
  const { place, drainOn } = sixLines();
  drainOn('13');
  const fresh = [line('2026-12-13T09:00:00.000Z', 'x'.repeat(2000)), line('2026-12-13T10:00:00.000Z', 'y')];
  writeFileSync(place.singleFile, text(...fresh));
  drainOn('14');
  assert.equal(place.month('2026-12'), text(...december, own('13'), ...fresh, own('14')));
});

test('a writer with no lock that goes on appending during the drains loses and doubles no line', async () => {
  const place = world('2026-12-01T00:00:00.000Z');
  const child = spawn(process.execPath, [APPEND_LINES, place.singleFile], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  let code = null;
  const ended = once(child, 'exit').then(([status]) => { code = status; });
  let day = 0;
  const nextDay = () => {
    const at = new Date(Date.UTC(2026, 11, 1) + (day += 1) * 60000 * 60 * 24).toISOString();
    place.set(at);
    place.store.log([line('2026-12-31T00:00:00.000Z', 'own')]);
  };
  while (code === null) {
    nextDay();
    await new Promise((resolve) => setImmediate(resolve));
  }
  await ended;
  nextDay();
  assert.equal(code, 0);
  assert.ok(day > 2, `${day} drains`);
  const foreign = ['2026-11', '2026-12'].map((month) => place.month(month).split('\n').filter((row) => row.includes('foreign-')));
  assert.deepEqual(foreign.map((rows) => rows.length), [200, 200]);
  assert.equal(`${foreign.flat().join('\n')}\n`, place.single());
});

test('a drain that fails keeps no line of the queue back, and the next write drains', () => {
  const { place, drainOn } = sixLines();
  mkdirSync(place.splitFile, { recursive: true });
  drainOn('13');
  assert.equal(place.month('2026-12'), text(...december, own('13')));
  assert.equal(place.month('2026-11'), text(...november));
  const late = line('2026-12-13T09:00:00.000Z', 'late');
  place.append(text(late));
  rmdirSync(place.splitFile);
  drainOn('13');
  assert.equal(place.month('2026-11'), text(...november));
  assert.equal(place.month('2026-12'), text(...december, own('13'), late, own('13')));
  assert.equal(JSON.parse(readFileSync(place.splitFile, 'utf8')).day, '2026-12-13');
});
