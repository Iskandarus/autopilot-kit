import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { mainFolderTask, setMainFolderTask } from '../../../service/state.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { relayHarness } from '../../relay/support.mjs';
import { LOCK_HELD, busyState, heldLock } from '../../service/state/held-lock.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { BRANCH, ISSUE, PR, contextOf, serviceWithRow } from '../support.mjs';

const BUSY = /service\.json could not be used: EBUSY/;
const MOVES_THE_FOLDER = /^git (switch|pull|branch -D)/;

let service;

afterEach(() => service.close());

async function arrange({ status, ...options }) {
  service = await serviceWithRow(status);
  const github = fakeGitHub(options);
  const folder = mainFolder();
  const lock = heldLock(folder);
  return { github, lock, context: { ...contextOf(service, folder), stateLock: lock.clock } };
}

async function arrangeMerged() {
  const world = await arrange({ status: 'owner', branch: BRANCH, issues: { [ISSUE]: { state: 'CLOSED', labels: [] } }, board: { [ISSUE]: 'Waiting for owner' }, pulls: { [PR]: { branch: BRANCH, closes: [ISSUE], state: 'MERGED' } } });
  setMainFolderTask(world.context.stateDir, { issue: ISSUE, branch: BRANCH });
  return world;
}

/** Lets another process take the lock when git first switches the branch. */
function lockAtSwitch(lock) {
  let held = false;
  const inner = replaceRunner((command, args, options) => {
    if (!held && command === 'git' && args[0] === 'switch') {
      held = true;
      lock.hold();
    }
    return inner(command, args, options);
  });
}

test('TC-mark-not-kept-05 done-here closes the task when the lock is taken after its checks and held past the wait', async () => {
  const { github, lock, context } = await arrangeMerged();
  lockAtSwitch(lock);

  const result = await steps['done-here'](context);

  assert.equal(result.ok, true);
  assert.equal(result.deleted, true);
  assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), ['git switch main', 'git pull --ff-only', `git branch -D ${BRANCH}`]);
  assert.equal(github.board.get(ISSUE), 'Done');
  assert.deepEqual(service.state.rows, []);
  assert.match(result.stateNotKept, LOCK_HELD);
});

test('TC-mark-not-kept-05 begin --here moves the card to In progress when the lock is taken and held past the wait', async () => {
  const { github, lock, context } = await arrange({ status: 'todo', board: { [ISSUE]: 'Todo' }, failing: ['git rev-parse --verify'] });
  lockAtSwitch(lock);
  const begin = () => steps.begin(context, [String(ISSUE), BRANCH, '--here']);

  const result = await begin();

  assert.equal(result.ok, true);
  assert.equal(github.board.get(ISSUE), 'In progress');
  assert.equal(service.state.rows[0].status, 'progress');
  assert.match(result.stateNotKept, LOCK_HELD);

  lock.release();
  const again = await begin();

  assert.equal(again.ok, true);
  assert.equal('stateNotKept' in again, false);
  assert.deepEqual(mainFolderTask(context.stateDir), { issue: ISSUE, branch: BRANCH });
});

for (const { step, args, also } of [
  { step: 'start', args: [], also: { baselineNeeded: true } },
  { step: 'wait', args: ['0.02'], also: { ownerActed: false } },
  { step: 'checks', args: [String(ISSUE)], also: {} },
]) {
  test(`TC-mark-not-kept-05 ${step} answers ok: false and names the state file that stays busy for over 3 s`, async (t) => {
    const { context } = await arrange({ status: 'todo' });
    busyState(t, context);

    const result = await steps[step](context, args);

    assert.equal(result.ok, false);
    assert.match(result.reason, BUSY);
    for (const [key, value] of Object.entries(also)) assert.equal(result[key], value);
  });
}

test('done-here changes nothing while the state file cannot be read', async (t) => {
  const { github, context } = await arrangeMerged();
  busyState(t, context);

  const result = await steps['done-here'](context);

  assert.equal(result.ok, false);
  assert.match(result.reason, BUSY);
  assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
});

test("start and the relay refuse a main folder on a task branch with the state file's error when it cannot be read", async (t) => {
  const harness = await relayHarness({ sessions: [] });
  service = harness.service;
  harness.github.branch = BRANCH;
  const folder = { root: harness.root, stateDir: harness.stateDir };
  const stateLock = heldLock(folder).clock;
  busyState(t, folder);
  const logged = [];

  const started = await steps.start({ ...contextOf(service, folder), stateLock });
  const code = await harness.start({ stateLock, log: (entry) => logged.push(entry) });

  assert.equal(started.ok, false);
  assert.equal(code, 0);
  assert.deepEqual(logged.map(({ event }) => event), ['refused']);
  for (const reason of [started.reason, logged[0].reason]) {
    assert.match(reason, /The main folder is on ops\/demo-here/);
    assert.match(reason, BUSY);
  }
  assert.equal(existsSync(join(harness.stateDir, 'lock.json')), false);
});
