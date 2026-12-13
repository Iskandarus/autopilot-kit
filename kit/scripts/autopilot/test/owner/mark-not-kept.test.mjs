import { mainFolder, worktreeFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { openState } from '../../service/state.mjs';
import { replaceRunner } from '../../shell.mjs';
import { steps } from '../../skill.mjs';
import { LOCK_HELD, busyState, heldLock } from '../service/state/held-lock.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { fakeService } from '../support/fake-service.mjs';
import { openJournal } from './support.mjs';

const ISSUE = 7012;
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
const ISSUE_READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;
const OWN_STEPS = [
  { step: 'ready', args: [String(ISSUE), String(PR), 'Adds pause.'], post: 'postCard', kind: 'card', posts: () => service.state.cards, readsBeforeMove: 2 },
  { step: 'ask', args: [String(ISSUE), 'Which name?', 'First (recommended)'], post: 'postQuestion', kind: 'question', posts: () => service.state.questions, readsBeforeMove: 1 },
];

let service;
let github;
let context;
let lock;
let logged;

beforeEach(async () => {
  service = await fakeService({ rows: [{ issue: ISSUE, title: 'Pause an upload', status: 'review' }] });
  github = fakeGitHub({ issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [ISSUE]: 'In review' }, pulls: { [PR]: { branch: BRANCH } } });
  const folder = mainFolder();
  lock = heldLock(folder);
  context = { ...folder, service: service.client(), stateLock: lock.clock };
  worktreeFolder(context.root, BRANCH);
  logged = openJournal(github);
});

afterEach(() => service.close());

/** Lets another process take the lock right after the service took what `post` sends. */
function lockAfter(post) {
  const send = context.service[post];
  context.service = {
    ...context.service,
    async [post](body) {
      const answer = await send(body);
      lock.hold();
      return answer;
    },
  };
}

/** Lets another process take the lock when the card moves, so the mark of the post is kept and only its clearing fails. */
function lockAtMove() {
  let held = false;
  const inner = replaceRunner((command, args, options) => {
    if (!held && command === 'gh' && args[1] === 'item-edit') {
      held = true;
      lock.hold();
    }
    return inner(command, args, options);
  });
}

const marks = () => openState(context.stateDir).data.posted;

for (const { step, args, post, kind, posts, readsBeforeMove } of OWN_STEPS) {
  test(`TC-mark-not-kept-01 ${step} posts no ${kind} while the lock of the state is held, and exactly one once it is free`, async () => {
    lock.hold();

    const refused = await steps[step](context, args);

    assert.equal(refused.ok, false);
    assert.equal(refused.retry, true);
    assert.match(refused.reason, LOCK_HELD);
    assert.deepEqual(posts(), []);
    assert.equal(github.board.get(ISSUE), 'In review');

    lock.release();
    assert.deepEqual(await steps[step](context, args), { ok: true });
    assert.equal(posts().length, 1);
    assert.equal(github.board.get(ISSUE), 'Waiting for owner');
  });

  test(`TC-mark-not-kept-02 ${step} moves the card when the lock is taken right after the post of the ${kind}`, async () => {
    lockAfter(post);

    const { stateNotKept, ...result } = await steps[step](context, args);

    assert.deepEqual(result, { ok: true });
    assert.match(stateNotKept, LOCK_HELD);
    assert.equal(github.board.get(ISSUE), 'Waiting for owner');
    assert.equal(posts().length, 1);
    assert.equal(logged().filter(({ event }) => event === step).length, 1);
  });

  for (const { name, between, column } of [
    { name: 'at once', between: async () => {}, column: 'Waiting for owner' },
    { name: 'after status todo by hand', between: () => steps.status(context, [String(ISSUE), 'todo']), column: 'Todo' },
  ]) {
    test(`${step} whose mark stays only because it could not be cleared asks for a repeat, which ${name} posts no second ${kind}`, async () => {
      lockAtMove();

      const result = await steps[step](context, args);

      assert.equal(result.ok, false);
      assert.equal(result.retry, true);
      assert.match(result.stateNotKept, LOCK_HELD);
      assert.match(result.reason, new RegExp(`The owner has the ${kind} .*Call ${step} again; nothing is posted twice`));
      assert.equal(github.board.get(ISSUE), 'Waiting for owner');
      assert.equal(Object.keys(marks()).length, 1);

      lock.release();
      await between();
      assert.equal(github.board.get(ISSUE), column);

      assert.deepEqual(await steps[step](context, args), { ok: true });
      assert.equal(posts().length, 1);
      assert.equal(github.board.get(ISSUE), 'Waiting for owner');
      assert.deepEqual(marks(), {});
      assert.equal(logged().filter(({ event }) => event === step).length, 1);
    });
  }

  for (const { name, refuse, says } of [
    { name: 'is refused', refuse: () => { github.writesRefused = true; }, says: /did not move to Waiting for owner\. / },
    { name: 'throws', refuse: () => { github.restFailures[ISSUE_READ] = [...Array(readsBeforeMove).fill(null), 'refused by the test']; }, says: /did not move to Waiting for owner \(.*refused by the test/ },
  ]) {
    test(`a move that ${name} after a ${kind} whose mark was not kept tells ${step} not to be called again`, async () => {
      lockAfter(post);
      refuse();

      const result = await steps[step](context, args);

      assert.equal(result.ok, false);
      assert.equal('retry' in result, false);
      assert.match(result.reason, new RegExp(`^The owner already has the ${kind} in the bot`));
      assert.match(result.reason, says);
      assert.match(result.reason, new RegExp(`Do not call ${step} again`));
      assert.match(result.stateNotKept, LOCK_HELD);
      assert.equal(posts().length, 1);
      assert.equal(github.board.get(ISSUE), 'In review');
    });
  }

  test(`${step} answers retry and posts no ${kind} while the state file cannot be read`, async (t) => {
    busyState(t, context);

    const result = await steps[step](context, args);

    assert.equal(result.ok, false);
    assert.equal(result.retry, true);
    assert.match(result.reason, /service\.json could not be used: EBUSY/);
    assert.deepEqual(posts(), []);
  });
}

test('a ready on the same head posts a new card once the owner skipped the one whose mark could not be cleared', async () => {
  const ready = () => steps.ready(context, [String(ISSUE), String(PR), 'Adds pause.']);
  lockAtMove();
  await ready();
  lock.release();
  service.addEvent('skip', { issue: ISSUE, pr: PR });

  const { skipped, failed } = await steps.next(context);

  assert.deepEqual(skipped, [{ issue: ISSUE, pr: PR }]);
  assert.deepEqual(failed, []);
  assert.deepEqual(marks(), {});
  assert.deepEqual(await ready(), { ok: true });
  assert.equal(service.state.cards.length, 2);
});
