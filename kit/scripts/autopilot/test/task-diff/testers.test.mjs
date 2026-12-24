import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { verdictsOf } from '../../parallel/testing/verdicts.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { advanceMain, at, commitIn, gitIn, headOf, testerRepos, writeEvents } from '../testing/support.mjs';
import { CHANGED, FILE, MOVES, ON_MAIN, oldPatchId } from './carry.mjs';

const ISSUE = 7552;

let repos;
let service = null;
let github;
let context;

afterEach(async () => {
  await service?.close();
  service = null;
});

const worktree = () => repos.worktrees[ISSUE];
const passed = () => verdictsOf(repos.root, ISSUE).passed;
const rebase = () => gitIn(worktree(), 'rebase', '-q', 'origin/main');

async function arrange(file, content) {
  repos = testerRepos([ISSUE]);
  advanceMain(repos, FILE, ON_MAIN);
  rebase();
  commitIn(worktree(), file, content);
  writeEvents(repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop', 'mobile'] });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Task', status: 'readytest' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Both' } });
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: service.client() };
}

async function desktopPass() {
  await steps['test-take'](context, ['desktop']);
  await steps['test-done'](context, ['desktop', String(ISSUE), 'pass']);
  assert.deepEqual(passed(), ['desktop']);
  assert.equal(github.testOn.get(ISSUE), 'Mobile');
}

test('TC-verdict-sees-whitespace-02 a commit that changes only an indent clears the desktop pass and Test on goes back to Both', async () => {
  await arrange('job.py', 'if a:\n  b = 1\n');
  await desktopPass();

  commitIn(worktree(), 'job.py', 'if a:\nb = 1\n');
  const queued = await steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Both']);

  assert.equal(queued.ok, true, queued.reason);
  assert.deepEqual(passed(), []);
  assert.equal(github.testOn.get(ISSUE), 'Both');
  assert.equal(github.board.get(ISSUE), 'Ready for test');
});

for (const { name, file, content } of MOVES) {
  test(`TC-verdict-sees-whitespace-03 a desktop pass is kept over a rebase on a main with ${name}`, async () => {
    await arrange(FILE, CHANGED);
    await desktopPass();
    const tested = headOf(repos, ISSUE);

    advanceMain(repos, file, content);
    rebase();

    assert.notEqual(headOf(repos, ISSUE), tested);
    assert.deepEqual(passed(), ['desktop']);
  });
}

const OLDER = [
  { result: 'pass', counted: { passed: ['desktop'], failed: [] } },
  { result: 'fail', counted: { passed: [], failed: ['desktop'] } },
];

for (const { result, counted } of OLDER) {
  test(`TC-verdict-sees-whitespace-04 a desktop ${result} with the older patch id counts for its own head and not after a rebase`, async () => {
    await arrange(FILE, CHANGED);
    const head = headOf(repos, ISSUE);
    writeEvents(repos, { ts: at('11'), event: 'qa', issue: ISSUE, group: 'desktop', result, head, patchId: oldPatchId(worktree(), head) });
    assert.deepEqual(verdictsOf(repos.root, ISSUE), counted);

    advanceMain(repos, MOVES[0].file, MOVES[0].content);
    rebase();

    assert.deepEqual(verdictsOf(repos.root, ISSUE), { passed: [], failed: [] });
  });
}
