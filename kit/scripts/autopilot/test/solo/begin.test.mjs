import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { setMainFolderTask } from '../../service/state.mjs';
import { steps } from '../../skill.mjs';
import { processRow, processTable } from '../lock/process-table.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { BRANCH, ISSUE, contextOf, serviceWithRow } from './support.mjs';

const NO_REFS = 'git rev-parse --verify';
const PUBSPEC_DIFFERS = 'git diff --quiet';

let service;

afterEach(() => service.close());

async function arrange(options = {}) {
  service = await serviceWithRow('todo');
  const github = fakeGitHub({ board: { [ISSUE]: 'Todo' }, ...options });
  return { github, context: contextOf(service) };
}

const beginHere = (context) => steps.begin(context, [String(ISSUE), BRANCH, '--here']);

for (const differs of [true, false]) {
  test(`TC-solo-main-folder-01 begin --here switches the main folder to a new branch from origin/main and sets the card, ${differs ? 'with' : 'without'} flutter pub get`, async () => {
    const { github, context } = await arrange({ failing: [NO_REFS, ...(differs ? [PUBSPEC_DIFFERS] : [])] });

    const result = await beginHere(context);

    assert.equal(result.ok, true);
    assert.equal(result.path, context.root);
    const git = github.folders.filter(({ line }) => /^git (fetch|switch|worktree)/.test(line));
    assert.deepEqual(git, [{ line: 'git fetch origin', cwd: context.root }, { line: `git switch --no-track -c ${BRANCH} refs/remotes/origin/main`, cwd: context.root }]);
    assert.equal(github.board.get(ISSUE), 'In progress');
    assert.equal(github.agents.get(ISSUE), 'ops');
    assert.equal(service.state.rows[0].status, 'progress');
    const pubGet = github.folders.filter(({ line }) => line === 'flutter pub get');
    assert.deepEqual(pubGet, differs ? [{ line: 'flutter pub get', cwd: join(context.root, 'app') }] : []);
    assert.equal(result.pubGet, differs);
  });
}

function lockOf({ stateDir }, lock) {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(join(stateDir, 'lock.json'), JSON.stringify(lock));
}

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

function liveRelay(context) {
  lockOf(context, { holder: 'relay', pid: process.pid, at: minutesAgo(1) });
  context.processes = processTable([processRow(process.pid, minutesAgo(2))]);
}

const refusals = [
  { name: 'a live relay holds the lock', given: liveRelay, reason: /the run's host holds the autopilot lock/ },
  { name: 'an editor chat took the lock 10 minutes ago', given: (context) => lockOf(context, { holder: 'chat', pid: 1, at: minutesAgo(10) }), reason: /the editor chat holds the autopilot lock/ },
  { name: 'the main folder has uncommitted changes', options: { dirty: true }, reason: /uncommitted changes/ },
  { name: 'the main folder is on the branch of another task', options: { branch: 'docs/other' }, given: ({ stateDir }) => setMainFolderTask(stateDir, { issue: 41, branch: 'docs/other' }), reason: /docs\/other, the branch of issue 41/ },
];

for (const { name, options, given, reason } of refusals) {
  test(`TC-solo-main-folder-02 begin --here refuses when ${name}, switches nothing and leaves the card in Todo`, async () => {
    const { github, context } = await arrange(options);
    given?.(context);

    const result = await beginHere(context);

    assert.equal(result.ok, false);
    assert.match(result.reason, reason);
    assert.deepEqual(github.commands.filter((line) => line.startsWith('git switch')), []);
    assert.equal(github.board.get(ISSUE), 'Todo');
  });
}
