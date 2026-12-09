import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openHistory } from '../../../heavy/history/store.mjs';
import { main } from '../../../heavy/lessons/lessons.mjs';
import { failedFilesOf } from '../../../heavy/lessons/red.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { recorderOf, seenCheck } from '../../../heavy/run/record.mjs';
import { capture, check, fixedNow, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const RED_OUTPUT = 'not ok 3 - kit/scripts/a.test.mjs\n  ---\nnot ok 7 - kit/scripts/b.test.mjs\nok 8 - kit/scripts/c.test.mjs\n';

function recording(name) {
  const dir = join(folder, name);
  const lessons = openLessons(join(dir, 'lessons.json'));
  const history = openHistory(join(dir, 'history.json'));
  const unit = check('unit tests');
  const now = fixedNow();
  return {
    dir,
    lessons,
    history,
    full: (code, stdout = '') => recorderOf({ check: unit, history, lessons, now })({ code, ms: 1000, output: { stdout } }),
    alone: (file, code) => recorderOf({ check: seenCheck('node', ['--test', file]), history, lessons, now })({ code, ms: 1000, output: {} }),
  };
}

test('the failed files are read from node:test and flutter output', () => {
  assert.deepEqual(failedFilesOf(RED_OUTPUT), ['kit/scripts/a.test.mjs', 'kit/scripts/b.test.mjs']);
  assert.deepEqual(failedFilesOf('00:05 +3 -1: test/zoom_test.dart: group case [E]\n'), ['test/zoom_test.dart']);
  assert.deepEqual(failedFilesOf('everything passed'), []);
});

test('TC-red-files-first-03 a full run after a red full run records requeued-red naming the red files', () => {
  const run = recording('three');
  run.full(1, RED_OUTPUT);
  assert.deepEqual(run.lessons.list(), []);
  run.full(0);
  const [lesson, ...others] = run.lessons.list();
  assert.equal(others.length, 0);
  assert.equal(lesson.kind, 'requeued-red');
  assert.equal(lesson.check, 'unit tests');
  assert.equal(lesson.count, 1);
  assert.match(lesson.what, /a\.test\.mjs/);
  assert.match(lesson.what, /b\.test\.mjs/);
  const { lines, deps } = capture();
  main(['--counts'], { ...deps, file: run.lessons.file });
  assert.deepEqual(lines.out, ['requeued-red 1']);
});

test('TC-red-files-first-04 files that passed alone are cleared, and a full pass clears them all', () => {
  const both = recording('four-both');
  both.full(1, RED_OUTPUT);
  both.alone('kit/scripts/a.test.mjs', 0);
  both.alone('kit/scripts/b.test.mjs', 0);
  both.full(0);
  assert.deepEqual(both.lessons.list(), []);

  const one = recording('four-one');
  one.full(1, RED_OUTPUT);
  one.alone('kit/scripts/a.test.mjs', 0);
  one.full(0);
  const [lesson] = one.lessons.list();
  assert.equal(lesson.kind, 'requeued-red');
  assert.doesNotMatch(lesson.what, /a\.test\.mjs/);
  assert.match(lesson.what, /b\.test\.mjs/);

  const cleared = recording('four-pass');
  cleared.full(1, RED_OUTPUT);
  cleared.alone('kit/scripts/a.test.mjs', 1);
  cleared.alone('kit/scripts/b.test.mjs', 1);
  assert.equal(JSON.parse(readFileSync(join(cleared.dir, 'red.json'), 'utf8'))['unit tests'].length, 2);
  cleared.full(0);
  cleared.full(0);
  assert.equal(cleared.lessons.list().length, 1);
  assert.equal(cleared.lessons.list()[0].count, 1);
});

test('TC-red-files-first-05 an unreadable red record or folder never throws, writes no lesson and keeps the history', () => {
  const broken = recording('five-json');
  mkdirSync(broken.dir, { recursive: true });
  writeFileSync(join(broken.dir, 'red.json'), 'not json');
  assert.doesNotThrow(() => broken.full(0));
  assert.deepEqual(broken.lessons.list(), []);
  assert.equal(broken.history.keys().length, 1);

  const blocked = recording('five-dir');
  writeFileSync(join(folder, 'five-dir'), 'a file where the heavy folder belongs');
  assert.doesNotThrow(() => blocked.full(1, RED_OUTPUT));
  assert.doesNotThrow(() => blocked.full(0));
  assert.deepEqual(blocked.lessons.list(), []);
  assert.equal(existsSync(join(blocked.dir, 'red.json')), false);
});
