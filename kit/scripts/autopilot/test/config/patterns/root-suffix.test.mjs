import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { readManifest } from '../../../kit/manifest.mjs';
import { hasTest } from '../../../parallel/cases.mjs';
import { matchesPattern, parsePattern, patternRoot } from '../../../config/patterns.mjs';
import { committedRepo, sandboxConfig, writeConfig, writeFiles } from '../support.mjs';

const REFUSAL = 'autopilot.config.json: securityPaths[0].paths[0] is not a path, a folder/ or folder/**/*suffix.';

const loadWith = (change) => {
  const { root } = mainFolder();
  const raw = sandboxConfig();
  change(raw);
  writeConfig(root, raw);
  return { root, config: loadConfig(root) };
};

const refusalOf = (path) => {
  try {
    loadWith((raw) => { raw.securityPaths = [{ name: 'a', paths: [path] }]; });
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.message;
  }
  return assert.fail(`${path} loaded`);
};

test('TC-kit-root-test-patterns-01 **/*_test.go matches main_test.go at the root and pkg/a/b_test.go below it, and nothing else', () => {
  const matched = ['main_test.go', 'pkg/a/b_test.go', 'main.go', 'pkg/a/b_test.go.bak', 'main_test.go/x.go'].map((path) => matchesPattern('**/*_test.go', path));

  assert.deepEqual(matched, [true, true, false, false, false]);
  assert.equal(patternRoot('**/*_test.go'), '.');
});

test('TC-kit-root-test-patterns-02 a temp Go project with main_test.go at its root loads with its tests named', () => {
  const { root, config } = loadWith((raw) => { raw.testCases = { folders: ['**/*_test.go'] }; });
  committedRepo(root, { 'main_test.go': 'test("TC-go-01 a root test")\n', 'pkg/a/b_test.go': 'test("TC-go-02 a nested test")\n', 'main.go': 'test("TC-go-03 not a test file")\n' });
  const previous = useConfig(config);

  try {
    assert.deepEqual(config.testCases.folders, ['**/*_test.go']);
    assert.deepEqual(['TC-go-01', 'TC-go-02', 'TC-go-03'].map((id) => hasTest(root, id)), [true, true, false]);
  } finally {
    useConfig(previous);
  }
});

test('TC-kit-root-test-patterns-03 the patterns of this project keep what they matched', () => {
  const cases = [
    ['app/test/', 'app/test/a_test.dart', true],
    ['app/tool/**/*_test.dart', 'app/tool/x/y/z_test.dart', true],
    ['scripts/**/*.test.mjs', 'scripts/a/b.test.mjs', true],
    ['scripts/**/*.test.mjs', 'scripts/b.test.mjs', true],
    ['app/tool/**/*_test.dart', 'app/tool_test.dart', false],
    ['app/tool/**/*_test.dart', 'app/lib/z_test.dart', false],
    ['scripts/**/*.test.mjs', 'other/scripts/a.test.mjs', false],
  ];

  assert.deepEqual(cases.map(([pattern, path]) => matchesPattern(pattern, path)), cases.map(([, , expected]) => expected));
  assert.deepEqual(parsePattern('scripts/**/*.test.mjs'), { prefix: 'scripts/', suffix: '.test.mjs', tree: true });
});

test('TC-kit-root-test-patterns-04 securityPaths takes **/*_secret.go through the same parser and refuses a malformed pattern with the same message', () => {
  const { config } = loadWith((raw) => { raw.securityPaths = [{ name: 'auth', paths: ['**/*_secret.go'] }]; raw.testCases = { folders: ['**/*_secret.go'] }; });
  assert.deepEqual(config.securityPaths, [{ name: 'auth', paths: ['**/*_secret.go'] }]);
  assert.deepEqual(config.testCases.folders, ['**/*_secret.go']);

  for (const bad of ['**/*', '**/a/*_x.go', '/**/*_x.go', '../**/*_x.go', '**/*a*b']) assert.equal(refusalOf(bad), REFUSAL, bad);
});

test('worktrees.copy refuses **/*_x.go, which would walk the whole repository, with the refusal of any bad pattern', () => {
  const copy = (path) => () => loadWith((raw) => { raw.worktrees.copy = [path]; });

  assert.throws(copy('**/*_x.go'), { message: 'autopilot.config.json: worktrees.copy[0] is not a path, a folder/ or folder/**/*suffix.' });
  assert.throws(copy('../x'), { message: 'autopilot.config.json: worktrees.copy[0] is not a path, a folder/ or folder/**/*suffix.' });
  assert.deepEqual(loadWith((raw) => { raw.worktrees.copy = ['libs/**/*.so']; }).config.worktrees.copy, ['libs/**/*.so']);
});

test('the manifest refuses **/*.x in files, exclude and seeds as before', () => {
  const read = (field) => () => readManifest(JSON.stringify({ files: ['scripts/'], [field]: ['**/*.x'] }));

  for (const field of ['files', 'exclude', 'seeds']) assert.throws(read(field), new RegExp(`${field} holds a value that is not a path`), field);
});
