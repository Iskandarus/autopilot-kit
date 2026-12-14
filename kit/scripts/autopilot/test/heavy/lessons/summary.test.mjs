import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { classify } from '../../../heavy/lessons/classify.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { testRun } from '../../../heavy/lessons/summary.mjs';
import { check, tempFolder } from './support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const INFO = '\u2139';
const tool = (command, ...args) => ({ name: command, command, args, cwd: '.', timeoutMs: 1000 });
const nodeTest = check('node-test');
const flutterTest = tool('flutter', 'test');
const pytest = tool('pytest');
const classified = (spec, text, status, more = {}) => classify({ ok: false, status, stdout: text, stderr: '', run: testRun(spec, text), ...more });

const FAULT_NODE = 'not ok 1 - TC-x a leftover is found when rmSync fails with EBUSY\n  Error: EBUSY: resource busy\n';
const red = [
  ['node TAP', nodeTest, `${FAULT_NODE}# tests 12\n# pass 11\n# fail 1\n`, 1],
  ['node spec', nodeTest, `${FAULT_NODE}${INFO} tests 12\n${INFO} pass 11\n${INFO} fail 1\n`, 1],
  ['flutter', flutterTest, '00:06 +10: command not found is reported\n00:07 +11 -1: Some tests failed.\n', 1],
  ['pytest', pytest, "E   unknown option '--x'\n=== 1 failed, 11 passed in 2.31s ===\n", 2],
];

test('TC-lesson-from-summary-01 a red run with a summary gives no lesson from the words of its tests', () => {
  for (const [name, spec, text, status] of red) {
    assert.equal(classified(spec, text, status), null, name);
    const file = join(folder, name.replace(' ', '-'), 'lessons.json');
    const kind = openLessons(file).record(spec, { result: { ok: false, status, stdout: text, stderr: '' }, what: 'x' });
    assert.equal(kind, null, name);
    assert.equal(existsSync(file), false, name);
  }
  assert.deepEqual(testRun(nodeTest, red[0][2]), { ran: 12, failed: 1 });
  assert.deepEqual(testRun(flutterTest, red[2][2]), { ran: 12, failed: 1 });
  assert.deepEqual(testRun(flutterTest, '00:03 +4: All tests passed!\n'), { ran: 4, failed: 0 });
  assert.deepEqual(testRun(tool('python3', '-m', 'pytest'), red[3][2]), { ran: 12, failed: 1 });
});

test('TC-lesson-from-summary-02 a run with no summary or no test is searched as a whole', () => {
  assert.equal(classified(nodeTest, "Unable to create '.git/index.lock'", 128), 'leftover');
  assert.equal(classified(flutterTest, 'flutter: command not found', 127), 'missing-tool');
  assert.equal(classified(pytest, 'error: unrecognized arguments: --foo', 2), 'broken-argument');
  assert.equal(classified(nodeTest, 'EBUSY: resource busy\n# tests 0\n# fail 0\n', 1), 'leftover');
});

test('TC-lesson-from-summary-03 a command with no reader, a scan of leftovers and a nested summary keep their kind', () => {
  assert.equal(classified(tool('dart', 'run', 'tool.dart'), 'EBUSY: resource busy', 1), 'leftover');
  assert.equal(classified(tool('make', 'test'), 'EBUSY: resource busy', 1), 'leftover');
  assert.equal(classified(nodeTest, '# tests 12\n# fail 1\n', 1, { leftovers: ['x.tmp'] }), 'leftover');
  const nested = 'EBUSY: resource busy\n# tests 12\n# fail 1\n    # tests 0\n    # fail 0\n';
  assert.deepEqual(testRun(nodeTest, nested), { ran: 12, failed: 1 });
  assert.equal(classified(nodeTest, nested, 1), null);
});

test('TC-lesson-from-summary-04 a summary with no passing test keeps the plain search, one with a passing test does not', () => {
  assert.equal(classified(nodeTest, "# tests 1\n# fail 1\nUnable to create '.git/index.lock'", 1), 'leftover');
  assert.equal(classified(flutterTest, '00:01 +0 -1: Some tests failed.\nflutter: command not found', 1), 'missing-tool');
  assert.equal(classified(pytest, 'error: unrecognized arguments: --foo\n=== 1 error in 0.12s ===\n', 2), 'broken-argument');
  assert.equal(classified(nodeTest, 'not ok 1 - EBUSY on rmSync\n# tests 12\n# fail 0\n', 1), null);
  const unframed = 'E   EBUSY: resource busy\n1 failed, 11 passed in 2.31s\n';
  assert.deepEqual(testRun(pytest, unframed), { ran: 12, failed: 1 });
  assert.equal(classified(pytest, unframed, 1), null);
});
