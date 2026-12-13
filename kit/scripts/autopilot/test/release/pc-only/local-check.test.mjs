import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { GOOD, GOOD_LIST, ROWS, SUITE, TREE, configOf, file, listOf, localCheck } from './local-fixtures.mjs';
import { localCheckProblems } from './local-check.mjs';
import { rowsOf, testFilesUnder } from './list.mjs';

const REPOSITORY = join(import.meta.dirname, '..', '..', '..', '..', '..', '..');
const realConfig = () => JSON.parse(readFileSync(join(REPOSITORY, 'autopilot.config.json'), 'utf8'));
const realList = () => readFileSync(join(import.meta.dirname, 'pc-only-tests.md'), 'utf8');
const realFiles = () => testFilesUnder(REPOSITORY, 'kit/scripts');

const problemsOf = (config, markdown = GOOD_LIST, files = TREE) => localCheckProblems({ config, markdown, files });

test('TC-kit-checks-in-cloud-01 the real configuration and the real list agree: the suite is unmarked and one local check runs the listed files by name', () => {
  const config = realConfig();

  assert.deepEqual(localCheckProblems({ config, markdown: realList(), files: realFiles() }), []);

  const { always } = config.checks;
  const suite = always.filter(({ local }) => !local);
  const [local, ...others] = always.filter(({ local }) => local);
  assert.equal(config.checks.runOn, 'hybrid');
  assert.equal(others.length, 0);
  assert.deepEqual(suite.map(({ run }) => run), [['node', '--test', 'kit/scripts/**/*.test.mjs']]);
  assert.equal(local.ownTemp, true);
  assert.notEqual(local.name, suite[0].name);
  const wanted = rowsOf(realList()).filter(({ when }) => ['off Windows', 'no .git'].includes(when)).map(({ file: name }) => name);
  assert.deepEqual([...local.run.slice(2)].sort(), [...new Set(wanted)].sort());
  assert.equal(local.run.slice(2).some((word) => word.includes('*')), false);
});

test('TC-kit-checks-in-cloud-02 the good fixture is clean, so each defect below is the one made', () => {
  assert.deepEqual(problemsOf(GOOD()), []);
});

const DEFECTS = [
  ['a listed file the local check does not run', configOf(localCheck([file('windows'), file('git')]), SUITE), GOOD_LIST, TREE, `${file('second')} has a row off Windows or no .git in pc-only-tests.md and the local check does not run it`],
  ['a listed file that is not in the tree', GOOD(), GOOD_LIST, TREE.filter((name) => name !== file('git')), `${file('git')} has a row in pc-only-tests.md and is not a test file in the tree`],
  ['a run file that is not in the tree', configOf(localCheck([file('windows'), file('second'), file('git'), file('gone')]), SUITE), GOOD_LIST, TREE, `${file('gone')} is run by the local check and is not a test file in the tree`],
  ['a file whose rows are only on Windows', configOf(localCheck([file('windows'), file('second'), file('git'), file('posix')]), SUITE), GOOD_LIST, TREE, `${file('posix')} is run by the local check and has no row off Windows or no .git in pc-only-tests.md`],
  ['a file whose rows are only no live variable', configOf(localCheck([file('windows'), file('second'), file('git'), file('live')]), SUITE), GOOD_LIST, TREE, `${file('live')} is run by the local check and has no row off Windows or no .git in pc-only-tests.md`],
  ['no check marked local', configOf({ ...localCheck(), local: undefined }, SUITE), GOOD_LIST, TREE, 'autopilot.config.json: no check of checks.always is marked local'],
  ['a local check with no ownTemp', configOf(localCheck(undefined, { ownTemp: false }), SUITE), GOOD_LIST, TREE, 'autopilot.config.json: the local check "node --test (this computer only)" has no ownTemp: true'],
  ['the mark on the suite', configOf(localCheck(), { ...SUITE, local: true }), GOOD_LIST, TREE, 'autopilot.config.json: 2 checks of checks.always are marked local, not one'],
  ['the mark on the suite alone', configOf({ ...SUITE, local: true }), GOOD_LIST, TREE, 'autopilot.config.json: the suite "node --test" is marked local and would never go to the cloud'],
  ['a glob in the local run', configOf(localCheck([file('windows'), file('second'), file('git'), 'kit/scripts/**/*.test.mjs']), SUITE), GOOD_LIST, TREE, 'autopilot.config.json: the local check runs the pattern kit/scripts/**/*.test.mjs, not a file by name'],
  ['a file run twice', configOf(localCheck([file('windows'), file('second'), file('git'), file('git')]), SUITE), GOOD_LIST, TREE, `${file('git')} is run twice by the local check`],
  ['a local check with the name of the suite', configOf(localCheck(undefined, { name: SUITE.name }), SUITE), GOOD_LIST, TREE, 'autopilot.config.json: the local check and the suite share the name "node --test"'],
  ['no suite', configOf(localCheck()), GOOD_LIST, TREE, 'autopilot.config.json: no check of checks.always runs the whole suite as node --test kit/scripts/**/*.test.mjs'],
  ['a suite with another run', configOf(localCheck(), { ...SUITE, run: ['node', '--test', 'kit/scripts/autopilot/**/*.test.mjs'] }), GOOD_LIST, TREE, 'autopilot.config.json: no check of checks.always runs the whole suite as node --test kit/scripts/**/*.test.mjs'],
  ['a row added for a file the local check lacks', GOOD(), listOf([...ROWS, ['plain', 'no .git']]), [...TREE], `${file('plain')} has a row off Windows or no .git in pc-only-tests.md and the local check does not run it`],
];

for (const [name, config, markdown, files, line] of DEFECTS) {
  test(`TC-kit-checks-in-cloud-02 ${name} is named with its file`, () => {
    assert.ok(problemsOf(config, markdown, files).includes(line), `${line}\n${problemsOf(config, markdown, files).join('\n')}`);
  });
}

test('TC-kit-checks-in-cloud-02 a scratch copy of the real configuration without one listed file names that file', () => {
  const config = realConfig();
  const local = config.checks.always.find(({ local: mark }) => mark);
  const [taken] = local.run.slice(2);
  local.run = local.run.filter((word) => word !== taken);

  const found = localCheckProblems({ config, markdown: realList(), files: realFiles() });

  assert.deepEqual(found, [`${taken} has a row off Windows or no .git in pc-only-tests.md and the local check does not run it`]);
});
