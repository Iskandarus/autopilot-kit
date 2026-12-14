import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JAVASCRIPT_PROJECT as PROJECT, afterChange } from './support.mjs';

const RULE = { tests: ['test/**/*.test.mjs'] };
const part = (...tests) => ({ runs: 'part', tests, of: 3 });
const changed = (files, rule = RULE, removed = []) => afterChange(PROJECT, files, rule, removed);

test('TC-touched-part-measure-01 a changed file runs the tests that reach it by imports, URLs or as themselves', () => {
  assert.deepEqual(changed({ 'src/money.mjs': 'export const money = 2;\n' }), part('test/cart.test.mjs'));
  assert.deepEqual(changed({ 'src/cli.mjs': 'export const cli = 2;\n' }), part('test/cli.test.mjs'));
  assert.deepEqual(changed({ 'test/user.test.mjs': 'export const user = 1;\n' }), part('test/user.test.mjs'));
});

test('TC-touched-part-measure-01 a deleted file still reaches the file that names it', () => {
  assert.deepEqual(changed({}, RULE, ['src/money.mjs']), part('test/cart.test.mjs'));
});

test('TC-touched-part-measure-01 an export from and a dynamic import count as names', () => {
  const reexport = { 'src/cart.mjs': "export { money } from './money.mjs';\n", 'src/money.mjs': 'export const money = 2;\n' };
  const dynamic = { 'src/cart.mjs': "export const load = async () => await import('./money.mjs');\n", 'src/money.mjs': 'export const money = 2;\n' };
  assert.deepEqual(changed(reexport), part('test/cart.test.mjs'));
  assert.deepEqual(changed(dynamic), part('test/cart.test.mjs'));
});

test('TC-touched-part-measure-03 a shared path, a path nothing knows and a part that is every test run everything with the reason', () => {
  const rule = { ...RULE, shared: ['package.json'] };
  const money = { 'src/money.mjs': 'export const money = 2;\n' };
  assert.deepEqual(changed({ ...money, 'package.json': '{"a":1}\n' }, rule), { runs: 'full', why: 'shared', path: 'package.json', of: 3 });
  assert.deepEqual(changed({ ...money, 'src/lonely.mjs': 'export const lonely = 2;\n' }, rule), { runs: 'full', why: 'unknown', path: 'src/lonely.mjs', of: 3 });
  assert.deepEqual(changed({ 'docs/guide.md': 'new\n' }, rule), { runs: 'full', why: 'unknown', path: 'docs/guide.md', of: 3 });
  assert.deepEqual(changed({ 'docs/guide.md': 'new\n', 'package.json': '{"a":1}\n' }, rule), { runs: 'full', why: 'shared', path: 'package.json', of: 3 });
  const all = { 'test/cart.test.mjs': '\n', 'test/cli.test.mjs': '\n', 'test/user.test.mjs': '\n' };
  assert.deepEqual(changed(all, rule), { runs: 'full', why: 'everything', of: 3 });
});

test('TC-touched-part-measure-04 a map adds to the imports and a stale entry is no entry', () => {
  const files = { 'docs/guide.md': 'new\n', 'src/money.mjs': 'export const money = 2;\n' };
  const withMap = (map) => changed(files, { ...RULE, map });
  assert.deepEqual(withMap([{ paths: ['docs/'], tests: ['test/user.test.mjs'] }]), part('test/cart.test.mjs', 'test/user.test.mjs'));
  assert.deepEqual(withMap([{ paths: ['docs/'], tests: [] }]), part('test/cart.test.mjs'));
  assert.deepEqual(withMap([{ paths: ['docs/'], tests: ['test/gone.test.mjs'] }]), { runs: 'full', why: 'unknown', path: 'docs/guide.md', of: 3 });
});

test('TC-touched-part-measure-04 two entries over one path add their tests whatever their order', () => {
  const files = { 'docs/guide.md': 'new\n' };
  const withMap = (map) => changed(files, { ...RULE, map });
  const named = { paths: ['docs/'], tests: ['test/user.test.mjs'] };
  const empty = { paths: ['docs/'], tests: [] };
  assert.deepEqual(withMap([empty, named]), part('test/user.test.mjs'));
  assert.deepEqual(withMap([named, empty]), part('test/user.test.mjs'));
});

test('TC-touched-part-measure-04 tests alongside a folder join a part but leave a path nothing names unknown', () => {
  const alongside = [{ paths: ['src/', 'docs/'], tests: ['test/user.test.mjs'] }];
  const money = { 'src/money.mjs': 'export const money = 2;\n' };
  assert.deepEqual(changed(money, { ...RULE, alongside }), part('test/cart.test.mjs', 'test/user.test.mjs'));
  assert.deepEqual(changed({ 'docs/guide.md': 'new\n' }, { ...RULE, alongside }), { runs: 'full', why: 'unknown', path: 'docs/guide.md', of: 3 });
});
