import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commit, head, makeRepo, measureIn, measureWith, status } from './support.mjs';
import { JAVASCRIPT_PROJECT } from './support.mjs';

const TESTS = ['a', 'b', 'c', 'd'].map((name) => `test/${name}.test.mjs`);
const BASE = Object.fromEntries([...TESTS.map((path, index) => [path, `import '../src/${'abcd'[index]}.mjs';\n`]), ...'abcd'.split('').map((name) => [`src/${name}.mjs`, `export const ${name} = 1;\n`]), ['package.json', '{}\n'], ['other/x.txt', 'x\n']]);

test('TC-touched-part-measure-05 the merges are summed up and the repository is left as it was', () => {
  const repo = makeRepo(BASE);
  commit(repo, { 'src/a.mjs': 'export const a = 2;\n' });
  commit(repo, { 'src/a.mjs': 'export const a = 3;\n', 'src/b.mjs': 'export const b = 2;\n' });
  commit(repo, { 'package.json': '{"a":1}\n' });
  commit(repo, { 'unknown/file.txt': 'x\n' });
  commit(repo, { 'other/x.txt': 'y\n' });
  const before = { head: head(repo), status: status(repo) };
  const rule = { paths: ['src/', 'test/', 'package.json', 'unknown/'], tests: ['test/**/*.test.mjs'], shared: ['package.json'] };
  const { code, stdout } = measureIn(repo, rule, ['--ref', 'main', '--merges', '100']);
  const answer = JSON.parse(stdout);
  assert.equal(code, 0);
  assert.deepEqual(answer.merges, [
    { runs: 'none' },
    { runs: 'full', why: 'unknown', path: 'unknown/file.txt', of: 4 },
    { runs: 'full', why: 'shared', path: 'package.json', of: 4 },
    { runs: 'part', tests: ['test/a.test.mjs', 'test/b.test.mjs'], of: 4 },
    { runs: 'part', tests: ['test/a.test.mjs'], of: 4 },
  ]);
  assert.deepEqual(answer.summary, { merges: 5, none: 1, part: 2, full: 2, why: { shared: 1, unknown: 1, everything: 0 }, share: { mean: 0.69, p25: 0.25, p50: 0.5, p75: 1 } });
  assert.deepEqual({ head: head(repo), status: status(repo) }, before);
});

test('TC-touched-part-measure-06 a fault exits 2 with one line on stderr and nothing on stdout', () => {
  const repo = makeRepo(JAVASCRIPT_PROJECT);
  const rule = { tests: ['test/**/*.test.mjs'] };
  const faults = [
    [measureWith(repo, ['--rule', 'no-such-rule.json', '--ref', 'main']), 'measure: the rule file no-such-rule.json cannot be read.\n'],
    [measureIn(repo, {}), 'measure: tests must be a list that is not empty.\n'],
    [measureIn(repo, { ...rule, docs: [] }), 'measure: docs is not a field.\n'],
    [measureIn(repo, rule, ['--ref', 'nope']), 'measure: git knows no commit nope.\n'],
    [measureIn(repo, rule, ['--ref', 'main', '--merges', '0']), 'measure: --merges must be a whole number above 0.\n'],
  ];
  for (const [result, line] of faults) assert.deepEqual({ code: result.code, stdout: result.stdout, stderr: result.stderr }, { code: 2, stdout: '', stderr: line });
});
