import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterChange } from './support.mjs';

const PROJECT = {
  'tool/run.mjs': 'export const run = 1;\n',
  'tool/other.mjs': 'export const other = 1;\n',
  'tool/deep/third.mjs': 'export const third = 1;\n',
  'settings.json': '{}\n',
  'test/run.test.mjs': "const HERE = dirname(fileURLToPath(import.meta.url));\nspawn(node, [join(HERE, '..', 'tool', 'run.mjs')]);\n",
  'test/other.test.mjs': "spawn(node, [join(import.meta.dirname, '..', 'tool', 'other.mjs')]);\n",
  'test/deep.test.mjs': "const TOOLS = join(import.meta.dirname, '..', 'tool');\nspawn(node, [join(TOOLS, 'deep', 'third.mjs')]);\n",
  'test/settings.test.mjs': "export const SETTINGS = join(dirname(dirname(fileURLToPath(import.meta.url))), 'settings.json');\n",
  'test/plain.test.mjs': "const file = join('tool', 'run.mjs');\n",
};
const RULE = { tests: ['test/**/*.test.mjs'] };
const part = (test) => ({ runs: 'part', tests: [test], of: 5 });

test('TC-touched-part-measure-01 a script or file joined from the folder of the test reaches the test that starts or reads it', () => {
  assert.deepEqual(afterChange(PROJECT, { 'tool/run.mjs': 'export const run = 2;\n' }, RULE), part('test/run.test.mjs'));
  assert.deepEqual(afterChange(PROJECT, { 'tool/other.mjs': 'export const other = 2;\n' }, RULE), part('test/other.test.mjs'));
  assert.deepEqual(afterChange(PROJECT, { 'tool/deep/third.mjs': 'export const third = 2;\n' }, RULE), part('test/deep.test.mjs'));
  assert.deepEqual(afterChange(PROJECT, { 'settings.json': '{"a":1}\n' }, RULE), part('test/settings.test.mjs'));
});
