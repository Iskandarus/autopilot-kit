import { MAIN_ROOT, runCli, seededQueue, snapshotOf, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { openLessons } from '../../../heavy/lessons/store.mjs';

const EXAMPLES = [
  [['--cwd', 'D:/repo/'], 2],
  [['--cwd', 'D:\\repo'], 2],
  [['--cwd', 'd:/repo'], 2],
  [[], 2, MAIN_ROOT],
  [['--cwd', 'D:/repo', '--main'], 0],
  [['--cwd', 'D:/repo-wt/task'], 0],
];

for (const [options, expected, processFolder] of EXAMPLES) {
  test(`TC-run-catalogue-04 a run with ${options.join(' ') || 'no --cwd'}${processFolder ? ` in the process folder ${processFolder}` : ''} exits ${expected}`, async () => {
    const dir = await seededQueue();
    const before = snapshotOf(dir);
    const lessons = openLessons(join(tempFolder(), 'lessons.json'));
    const result = await runCli(['run', 'cpu', '--holder', 'kit-1', '--run', 'node --test', ...options], { dir, lessons, ...(processFolder ? { processFolder } : {}) });
    assert.equal(result.code, expected, result.err);
    assert.equal(result.calls.length, expected === 0 ? 1 : 0);
    assert.equal(lessons.list().length, expected === 0 ? 0 : 1);
    if (expected !== 0) assert.deepEqual(snapshotOf(dir), before);
  });
}
