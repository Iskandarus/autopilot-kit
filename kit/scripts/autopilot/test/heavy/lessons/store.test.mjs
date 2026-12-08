import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runChecks } from '../../../gates.mjs';
import { main } from '../../../heavy/lessons/lessons.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { MINUTE, capture, check, fakeRunner, fixedNow, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const fileOf = (name) => join(folder, name, 'lessons.json');
const logOf = (name) => join(folder, `${name}.log`);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const run = (argv, file) => {
  const { lines, deps } = capture();
  return { code: main(argv, { ...deps, file }), ...lines };
};

test('TC-method-lessons-01 a timed-out check records a timeout lesson the command lists', () => {
  const file = fileOf('one');
  const { runner } = fakeRunner([{ ok: false, status: null, timedOut: true, durationMs: 35 * MINUTE }]);
  runChecks([check('unit tests', 35)], logOf('one'), { runner, lessons: openLessons(file), now: fixedNow() });
  const lessons = readJson(file);
  assert.equal(lessons.length, 1);
  const [lesson] = lessons;
  assert.deepEqual([lesson.kind, lesson.check, lesson.count], ['timeout', 'unit tests', 1]);
  assert.match(lesson.what, /timed out after 35 min \(limit 35 min\)/);
  assert.ok(lesson.why && lesson.right);
  const listed = run([], file);
  assert.equal(listed.code, 0);
  assert.match(listed.out[0], /timeout.*unit tests.*x1/);
});

test('TC-method-lessons-03 a test failure, an unknown exit and a pass record nothing', () => {
  const file = fileOf('three');
  const answers = [{ ok: false, status: 1, stderr: '3 tests failed' }, { ok: false, status: 1, stdout: 'Usage: expected 2 arguments' }, { ok: false, status: 2, stderr: 'bad' }, { ok: true, status: 0 }];
  const { runner } = fakeRunner(answers);
  const checks = answers.map((_, index) => check(`c${index}`));
  runChecks(checks, logOf('three'), { runner, lessons: openLessons(file), now: fixedNow() });
  assert.equal(existsSync(file), false);
  assert.deepEqual(run([], file), { code: 0, out: ['No lesson recorded.'], err: [] });
});

test('TC-method-lessons-04 the same kind on the same check counts up', () => {
  const file = fileOf('four');
  const lessons = openLessons(file);
  const timeout = { result: { ok: false, status: null, timedOut: true }, what: 'timed out' };
  for (const at of [1000, 2000, 3000]) lessons.record(check('unit tests'), { ...timeout, at });
  lessons.record(check('form'), { ...timeout, at: 4000 });
  lessons.record(check('unit tests'), { result: { ok: false, status: 127 }, what: 'failed with 127', at: 5000 });
  const all = readJson(file);
  assert.equal(all.length, 3);
  const same = all.find((lesson) => lesson.kind === 'timeout' && lesson.check === 'unit tests');
  assert.deepEqual([same.count, same.firstSeen, same.lastSeen], [3, 1000, 3000]);
  assert.deepEqual(run(['--counts'], file).out, ['timeout 4', 'missing-tool 1']);
  assert.equal(run(['--json'], file).out[0].includes('"count": 3'), true);
});

test('TC-method-lessons-05 lessons.md lists each lesson in plain characters and is rewritten whole', () => {
  const file = fileOf('five');
  const lessons = openLessons(file);
  const markdown = () => readFileSync(join(folder, 'five', 'lessons.md'), 'utf8');
  lessons.record(check('unit tests'), { result: { ok: false, status: null, timedOut: true }, what: 'timed out after 35 min (limit 35 min)', at: 1 });
  assert.match(markdown(), /^- timeout on unit tests \(x1\): timed out after 35 min \(limit 35 min\)\. Why: .+\. Right way: .+$/m);
  lessons.record(check('form'), { result: { ok: false, status: 127 }, what: 'failed with 127', at: 2 });
  lessons.record(check('form'), { result: { ok: false, status: 127 }, what: 'failed with 127', at: 3 });
  const text = markdown();
  assert.equal(text.match(/^- /gm).length, 2);
  assert.match(text, /^- missing-tool on form \(x2\)/m);
  assert.equal([...text].every((character) => character.codePointAt(0) <= 126), true);
});

test('TC-method-lessons-06 an unreadable lessons file stops no run and is reported by the command', () => {
  const file = fileOf('six');
  const lessons = openLessons(file);
  lessons.record(check('x'), { result: { ok: false, status: 127 }, what: 'w', at: 1 });
  writeFileSync(file, '{bad');
  const { runner } = fakeRunner([{ ok: false, status: 127, stderr: 'x: command not found' }]);
  const outcome = runChecks([check('x')], logOf('six'), { runner, lessons, now: fixedNow() });
  assert.deepEqual(outcome.failures, ['x']);
  assert.equal(readFileSync(file, 'utf8'), '{bad');
  const listed = run([], file);
  assert.equal(listed.code, 1);
  assert.deepEqual(listed.err, [`The lessons file ${file} does not parse`]);
  assert.deepEqual(listed.out, []);
  const wrong = run(['--bogus'], file);
  assert.equal(wrong.code, 2);
  assert.match(wrong.err[0], /^usage: /);
});

test('a passing run whose output names EBUSY and a missing command records nothing', () => {
  const file = fileOf('seven');
  const stdout = 'TC-machine-load-05 the first rmSync fails with EBUSY\nx: command not found';
  const { runner } = fakeRunner([{ ok: true, status: 0, stdout }]);
  runChecks([check('node --test')], logOf('seven'), { runner, lessons: openLessons(file), now: fixedNow() });
  assert.equal(existsSync(file), false);
});

test('a check that leaves a file in its temp folder records a leftover lesson, a stopped run records none', () => {
  const file = fileOf('eight');
  const leaving = (command, args, { env }) => {
    writeFileSync(join(env.TEMP, 'left.tmp'), 'x');
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  runChecks([{ ...check('own temp'), ownTemp: true }], logOf('eight'), { runner: leaving, lessons: openLessons(file), now: fixedNow() });
  assert.deepEqual(readJson(file).map((lesson) => [lesson.kind, lesson.check]), [['leftover', 'own temp']]);
  const stopped = fileOf('eight-stopped');
  const { runner } = fakeRunner([{ ok: false, status: null, stopped: true }]);
  runChecks([check('stopped')], logOf('eight-stopped'), { runner, lessons: openLessons(stopped), now: fixedNow() });
  assert.equal(existsSync(stopped), false);
});

test('a check name or a leftover with line breaks and other characters stays one plain line', () => {
  const file = fileOf('nine');
  const lessons = openLessons(file);
  const name = `unit\ntests ${String.fromCharCode(0xe9, 0x2014)}`;
  const what = `left x\r\ny.tmp, ${String.fromCharCode(0x436)}`;
  lessons.record(check(name), { result: { ok: false, status: 127 }, what, at: 1 });
  const text = readFileSync(join(folder, 'nine', 'lessons.md'), 'utf8');
  assert.equal(text.split('\n').filter((line) => line.startsWith('- ')).length, 1);
  assert.equal(text.trimEnd().split('\n').length, 3);
  assert.match(text, /^- missing-tool on unit tests \?\? \(x1\): left x y\.tmp, \?\. /m);
  assert.equal([...text].every((character) => character === '\n' || (character.codePointAt(0) >= 32 && character.codePointAt(0) <= 126)), true);
});
