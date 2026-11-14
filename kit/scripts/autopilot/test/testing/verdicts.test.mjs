import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { verdictsOf } from '../../parallel/testing/verdicts.mjs';
import { connect } from '../../service/api.mjs';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { at, advanceMain, commitIn, eventsOf, fileOf, gitIn, headOf, patchIdAt, testerRepos, writeEvents } from './support.mjs';

const ISSUE = 7404;

let repos;
let service;
let github;
let context;

async function arrange(issues = {}) {
  repos = testerRepos([ISSUE]);
  writeEvents(repos, { ts: at('10'), event: 'test_queue', issue: ISSUE, needs: ['desktop', 'mobile'] });
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Verdicts', status: 'readytest' }] });
  github = fakeGitHub({ realGit: true, board: { [ISSUE]: 'Ready for test' }, testOn: { [ISSUE]: 'Both' }, issues });
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: connect({ url: service.url, token: service.token }) };
}

afterEach(async () => {
  await service?.close();
});

const worktree = () => repos.worktrees[ISSUE];
const requeue = () => steps.status(context, [String(ISSUE), 'readytest', '--test-on', 'Both']);
const passedGroups = () => verdictsOf(context.root, ISSUE).passed;

async function desktopPass() {
  const taken = await steps['test-take'](context, ['desktop']);
  await steps['test-done'](context, ['desktop', String(ISSUE), 'pass']);
  return taken.head;
}

test('TC-testers-take-tasks-04 the desktop pass carries the patch id of the task diff at its head', async () => {
  await arrange();

  const head = await desktopPass();

  const [qa] = eventsOf(repos).filter((event) => event.event === 'qa');
  assert.equal(qa.head, head);
  assert.equal(qa.patchId, patchIdAt(repos, ISSUE, head));
  assert.deepEqual(passedGroups(), ['desktop']);
  assert.equal(github.testOn.get(ISSUE), 'Mobile');
});

test('TC-testers-take-tasks-04 a new commit in the task code clears the verdicts and Test on goes back to Both', async () => {
  await arrange();
  await desktopPass();

  commitIn(worktree(), 'app/lib/x.dart', 'final x = 1;\n', 'Fix x');
  const queued = await requeue();

  assert.equal(queued.ok, true);
  assert.deepEqual(passedGroups(), []);
  assert.equal(github.testOn.get(ISSUE), 'Both');
  assert.equal(github.board.get(ISSUE), 'Ready for test');
});

test('TC-testers-take-tasks-04 a clean rebase onto a newer origin/main keeps the verdict and Test on stays Mobile', async () => {
  await arrange();
  const before = await desktopPass();
  advanceMain(repos, 'app/lib/other.dart', 'other\n');

  const taken = await steps['test-take'](context, ['mobile']);

  assert.equal(taken.issue, ISSUE);
  assert.notEqual(taken.head, before);
  assert.equal(gitIn(worktree(), 'merge-base', 'origin/main', 'HEAD'), gitIn(repos.root, 'rev-parse', 'origin/main'));
  assert.equal(patchIdAt(repos, ISSUE, taken.head), patchIdAt(repos, ISSUE, before));
  assert.deepEqual(passedGroups(), ['desktop']);
  assert.equal(github.testOn.get(ISSUE), 'Mobile');

  await steps['test-done'](context, ['mobile', String(ISSUE), 'pass']);

  assert.equal(github.board.get(ISSUE), 'In review');
});

test('TC-testers-take-tasks-04 the same rebase queued again by the Lead keeps the verdict with Mobile left', async () => {
  await arrange();
  await desktopPass();
  advanceMain(repos, 'app/lib/other.dart', 'other\n');
  gitIn(worktree(), 'rebase', '-q', 'origin/main');

  await requeue();

  assert.deepEqual(passedGroups(), ['desktop']);
  assert.equal(github.testOn.get(ISSUE), 'Mobile');
});

test('TC-testers-take-tasks-04 a rebase that resolves a conflict and so changes the diff clears the verdict', async () => {
  await arrange();
  await desktopPass();
  advanceMain(repos, fileOf(ISSUE), 'main line\n');

  const taken = await steps['test-take'](context, ['mobile']);

  assert.deepEqual(taken, { ok: true, taken: null, conflicts: [{ issue: ISSUE, files: [fileOf(ISSUE)] }] });
  assert.equal(github.board.get(ISSUE), 'Todo');
  try {
    gitIn(worktree(), 'rebase', 'origin/main');
  } catch {
    writeFileSync(join(worktree(), fileOf(ISSUE)), 'main line\ntask line\n');
    gitIn(worktree(), 'add', fileOf(ISSUE));
    gitIn(worktree(), '-c', 'core.editor=true', 'rebase', '--continue');
  }
  assert.notEqual(patchIdAt(repos, ISSUE, headOf(repos, ISSUE)), eventsOf(repos).find((event) => event.event === 'qa').patchId);

  await requeue();

  assert.deepEqual(passedGroups(), []);
  assert.equal(github.testOn.get(ISSUE), 'Both');
});

test('TC-testers-take-tasks-04 queued again after a clean rebase with both passes kept, the card goes on to In review for ready', async () => {
  await arrange();
  await desktopPass();
  await steps['test-take'](context, ['mobile']);
  await steps['test-done'](context, ['mobile', String(ISSUE), 'pass']);
  advanceMain(repos, 'app/lib/other.dart', 'other\n');
  gitIn(worktree(), 'rebase', '-q', 'origin/main');

  const queued = await requeue();

  assert.equal(queued.status, 'review');
  assert.equal(queued.next, 'ready');
  assert.equal(github.board.get(ISSUE), 'In review');
  assert.equal(github.agents.get(ISSUE), 'flutter');
  assert.equal(github.testOn.has(ISSUE), false);
});

test('the queue entry without --test-on takes what the task needs from the device cases of its issue', async () => {
  const body = '## Test cases\n\n| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n| TC-demo-01 | happy | device-android | Given a, when b, then c | AC1 |\n';
  await arrange({ [ISSUE]: { state: 'OPEN', labels: [], body } });

  const queued = await steps.status(context, [String(ISSUE), 'readytest']);

  assert.equal(queued.ok, true);
  assert.equal(github.testOn.get(ISSUE), 'Mobile');
  assert.deepEqual(eventsOf(repos).filter((event) => event.event === 'test_queue').at(-1).needs, ['mobile']);
});

test('a patch id that cannot be read on the task worktree counts no verdict, so the card is checked again', async () => {
  await arrange();
  await desktopPass();

  github.failing.add('git diff origin/main...');

  assert.deepEqual(verdictsOf(context.root, ISSUE), { passed: [], failed: [] });
});

test('a task worktree whose head cannot be read counts no verdict', async () => {
  await arrange();
  await desktopPass();

  github.failing.add('git rev-parse HEAD');

  assert.deepEqual(verdictsOf(context.root, ISSUE), { passed: [], failed: [] });
});

test('with no task worktree to compare every verdict since the latest reopen counts', async () => {
  await arrange();
  await desktopPass();

  gitIn(repos.root, 'worktree', 'remove', '--force', worktree());

  assert.deepEqual(passedGroups(), ['desktop']);
});
