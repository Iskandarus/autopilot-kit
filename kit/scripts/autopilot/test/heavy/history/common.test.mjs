import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { plainFolder } from '../../../heavy/catalogue/folder.mjs';
import { historyKey, historyOf, openHistory } from '../../../heavy/history/store.mjs';
import { runLines } from '../../resources/history/lines.mjs';
import { MINUTE, check, entry, recordRun, tempFolder } from './support.mjs';

const folder = realpathSync(tempFolder());
after(() => rmSync(folder, { recursive: true, force: true }));

const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

test('TC-run-history-06 the runs sit in the machine\'s history under the repository, and a second worktree sees the run recorded from the first', () => {
  const first = join(folder, 'first');
  const second = join(folder, 'second');
  git(folder, 'init', '-q', first);
  git(first, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(first, 'worktree', 'add', '-q', second, '-b', 'other');
  const node = check('node --test');
  assert.equal(recordRun(historyOf(first), node, entry('passed', 28)), true);
  assert.equal(historyOf(second).limit(node, 30 * MINUTE), 35 * MINUTE);
  const finished = runLines(process.env.AUTOPILOT_RESOURCES_DIR).filter(({ event }) => event === 'finished');
  assert.deepEqual(finished.map(({ repo, kind, command, result }) => ({ repo, kind, command, result })), [{ repo: plainFolder(first), kind: 'node --test', command: 'node --test', result: 'passed' }]);
  assert.equal(existsSync(join(first, '.git', 'autopilot', 'heavy', 'history.json')), false);
});

/** A temp repository `name` with a second worktree, and a folder of the machine's history of its own. */
function repository(name) {
  const first = join(folder, name, 'main');
  const second = join(folder, name, 'second');
  mkdirSync(join(folder, name), { recursive: true });
  git(join(folder, name), 'init', '-q', first);
  git(first, 'commit', '-q', '--allow-empty', '-m', 'start');
  git(first, 'worktree', 'add', '-q', second, '-b', 'other');
  return { first, second, dir: join(folder, name, 'machine') };
}

const CLOUD_MACHINE = 'aws/123456789012/us-east-1';

test('TC-one-queue-one-history-04 a pass recorded from a second worktree raises the limit the first one reads', () => {
  const { first, second, dir } = repository('pass');
  const node = check('node --test');
  recordRun(historyOf(second, { dir }), node, entry('passed', 28));
  assert.equal(historyOf(first, { dir }).limit(node, 30 * MINUTE), 35 * MINUTE);
});

const OTHERS = [
  ['under another repository', ({ dir }, node) => recordRun(openHistory({ dir, repo: 'd:/elsewhere/other' }), node, entry('passed', 28))],
  ['under another command', ({ second, dir }) => recordRun(historyOf(second, { dir }), check('node --test', 30, 'node', ['--test', 'a.mjs']), entry('passed', 28))],
  ['on the cloud', ({ second, dir }, node) => historyOf(second, { dir }).start(node, { machine: CLOUD_MACHINE, resource: `cloud:${CLOUD_MACHINE}` }).finish({ result: 'passed', ms: 28 * MINUTE })],
  ...['overLimit', 'stopped', 'timedOut'].map((outcome) => [`with ${outcome}`, ({ second, dir }, node) => recordRun(historyOf(second, { dir }), node, entry(outcome, 28))]),
];

for (const [label, write] of OTHERS) {
  test(`TC-one-queue-one-history-04 a run of 28 min ${label} leaves the limit at the configured 30 min`, () => {
    const place = repository(label.replace(/\W+/g, '-'));
    const node = check('node --test');
    write(place, node);
    assert.equal(historyOf(place.first, { dir: place.dir }).limit(node, 30 * MINUTE), 30 * MINUTE);
  });
}

test('TC-one-queue-one-history-04 the older history.json counts only while the one history holds no run of the check, and stays byte for byte', () => {
  const { first, second, dir } = repository('older');
  const node = check('node --test');
  const file = join(first, '.git', 'autopilot', 'heavy', 'history.json');
  mkdirSync(join(first, '.git', 'autopilot', 'heavy'), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ [historyKey(node)]: [entry('passed', 28)] }, null, 2)}\n`);
  const before = readFileSync(file);
  assert.equal(historyOf(first, { dir }).limit(node, 30 * MINUTE), 35 * MINUTE);
  recordRun(historyOf(second, { dir }), node, entry('passed', 10));
  assert.equal(historyOf(first, { dir }).limit(node, 30 * MINUTE), 30 * MINUTE);
  assert.deepEqual(readFileSync(file), before);
});

test('TC-one-queue-one-history-04 a recorded run writes no history.json where there was none', () => {
  const { first, second, dir } = repository('absent');
  recordRun(historyOf(second, { dir }), check('node --test'), entry('passed', 10));
  assert.equal(existsSync(join(first, '.git', 'autopilot', 'heavy', 'history.json')), false);
});
