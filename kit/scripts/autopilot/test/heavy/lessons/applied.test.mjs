import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../../../gates.mjs';
import { openHistory } from '../../../heavy/history/store.mjs';
import { limitOf } from '../../../heavy/lessons/apply.mjs';
import { main } from '../../../heavy/lessons/lessons.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { recordRun } from '../history/support.mjs';
import { MINUTE, capture, check, fakeRunner, fixedNow, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const fileOf = (name) => join(folder, name, 'lessons.json');
const logOf = (name) => join(folder, `${name}.log`);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const timeout = { ok: false, status: null, timedOut: true };

function runTimes(name, answers) {
  const file = fileOf(name);
  const { runner, calls } = fakeRunner(answers);
  const lessons = openLessons(file);
  answers.forEach(() => runChecks([check('unit tests')], logOf(name), { runner, lessons, now: fixedNow() }));
  return { file, limits: calls.map((call) => call.timeoutMs), lessons };
}

test('TC-lessons-applied-01 the run after a timeout at 30 min gets 45 min and the lesson shows it', () => {
  const { file, limits } = runTimes('one', [timeout, { ok: true, status: 0 }]);
  assert.deepEqual(limits, [1800000, 2700000]);
  const [lesson] = readJson(file);
  assert.equal(lesson.applied, 'limit raised to 45 min');
  const { lines, deps } = capture();
  main([], { ...deps, file });
  assert.match(lines.out[0], /applied: limit raised to 45 min$/);
});

test('TC-lessons-applied-02 repeated timeouts raise the limit 30, 45, 68, then to the ceiling of 90 min', () => {
  const { limits } = runTimes('two', [timeout, timeout, timeout, { ok: true, status: 0 }]);
  assert.deepEqual(limits, [30 * MINUTE, 45 * MINUTE, 68 * MINUTE, 90 * MINUTE]);
});

test('TC-lessons-applied-03 a timeout at the ceiling stays unapplied and names the config and a split', () => {
  const { file, limits } = runTimes('three', [timeout, timeout, timeout, timeout, { ok: true, status: 0 }]);
  assert.deepEqual(limits.slice(3), [5400000, 5400000]);
  const [lesson] = readJson(file);
  assert.equal(lesson.count, 4);
  assert.equal(lesson.applied, null);
  assert.match(lesson.right, /timeoutMinutes/);
  assert.match(lesson.right, /autopilot\.config\.json/);
  assert.match(lesson.right, /split the suite/);
  const { lines, deps } = capture();
  main([], { ...deps, file });
  assert.match(lines.out[0], /applied: no$/);
});

test('TC-lessons-applied-04 the limit is the larger of the lesson floor and the history pace, and a pass keeps the lesson', () => {
  const at = '2026-12-08T00:00:00.000Z';
  const unit = check('unit tests');
  const file = fileOf('four');
  const lessons = openLessons(file);
  lessons.record(unit, { result: timeout, what: 'timed out', at: 1 });
  const longest = openHistory({ dir: join(folder, 'four-long') });
  recordRun(longest, unit, { outcome: 'passed', ms: 40 * MINUTE, at });
  assert.equal(limitOf(unit, { history: longest, lessons }), 50 * MINUTE);
  const shorter = openHistory({ dir: join(folder, 'four-short') });
  recordRun(shorter, unit, { outcome: 'passed', ms: 20 * MINUTE, at });
  assert.equal(limitOf(unit, { history: shorter, lessons }), 45 * MINUTE);
  const { runner, calls } = fakeRunner([{ ok: true, status: 0, durationMs: 38 * MINUTE }]);
  runChecks([unit], logOf('four'), { runner, lessons, now: fixedNow() });
  assert.equal(calls[0].timeoutMs, 45 * MINUTE);
  const [lesson] = readJson(file);
  assert.deepEqual([lesson.count, lesson.floorMs], [1, 45 * MINUTE]);
  assert.equal(limitOf(unit, { lessons }), 45 * MINUTE);
});

test('TC-lessons-applied-05 a missing-tool lesson changes no limit and is listed as not applied', () => {
  const { file, limits } = runTimes('five', [{ ok: false, status: 127, stderr: 'x: command not found' }, { ok: true, status: 0 }]);
  assert.deepEqual(limits, [1800000, 1800000]);
  const [lesson] = readJson(file);
  assert.equal(lesson.kind, 'missing-tool');
  const { lines, deps } = capture();
  main([], { ...deps, file });
  assert.match(lines.out[0], /applied: no$/);
});

test('a timeout lesson of one check leaves the limit of another check alone', () => {
  const file = fileOf('six');
  const lessons = openLessons(file);
  lessons.record(check('unit tests'), { result: timeout, what: 'timed out', at: 1 });
  assert.equal(lessons.floor(check('unit tests')), 45 * MINUTE);
  assert.equal(lessons.floor(check('form')), 0);
});
