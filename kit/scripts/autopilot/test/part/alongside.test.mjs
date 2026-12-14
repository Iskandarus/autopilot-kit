import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterChange, makeRepo, measureIn } from './support.mjs';

const PROJECT = {
  'src/a.mjs': 'export const a = 1;\n',
  'src/b.mjs': 'export const b = 1;\n',
  'test/a.test.mjs': "import '../src/a.mjs';\n",
  'test/b.test.mjs': "import '../src/b.mjs';\n",
  'test/folder.test.mjs': 'export {};\n',
};
const TESTS = ['test/**/*.test.mjs'];
const change = (rule) => afterChange(PROJECT, { 'src/a.mjs': 'export const a = 2;\n' }, { tests: TESTS, ...rule });

test('an alongside entry adds the tests it names when a changed path matches', () => {
  const row = change({ alongside: [{ paths: ['src/'], tests: ['test/folder.test.mjs'] }] });
  assert.deepEqual(row, { runs: 'part', tests: ['test/a.test.mjs', 'test/folder.test.mjs'], of: 3 });
});

test('an alongside entry that matches no test of the commit adds nothing', () => {
  const row = change({ alongside: [{ paths: ['src/'], tests: ['test/missing.test.mjs'] }, { paths: ['docs/'], tests: ['test/folder.test.mjs'] }] });
  assert.deepEqual(row, { runs: 'part', tests: ['test/a.test.mjs'], of: 3 });
});

test('an alongside entry that completes the set makes the choice everything', () => {
  const row = change({ alongside: [{ paths: ['src/'], tests: ['test/b.test.mjs', 'test/folder.test.mjs'] }] });
  assert.deepEqual(row, { runs: 'full', why: 'everything', of: 3 });
});

test('an alongside entry that is not of its form is refused', () => {
  const repo = makeRepo(PROJECT);
  const faults = [
    [{ alongside: {} }, 'measure: alongside must be a list.\n'],
    [{ alongside: [{ paths: ['src/'], tests: 'x' }] }, 'measure: alongside[0].tests must be a list.\n'],
    [{ alongside: [{ paths: [], tests: ['x'] }] }, 'measure: alongside[0].paths must be a list that is not empty.\n'],
    [{ alongside: [{ paths: ['src/'], tests: ['x'], x: 1 }] }, 'measure: alongside[0].x is not a field.\n'],
  ];
  for (const [extra, line] of faults) {
    const result = measureIn(repo, { tests: TESTS, ...extra });
    assert.deepEqual({ code: result.code, stdout: result.stdout, stderr: result.stderr }, { code: 2, stdout: '', stderr: line });
  }
});
