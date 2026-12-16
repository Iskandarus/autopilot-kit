import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openState } from '../../../../service/state.mjs';
import { BRANCH, ISSUE, PR } from '../support.mjs';
import { POSTED, PRESSED_AFTER_END, PRESSED_BEFORE_NEXT, SENT_BACK, assertSentBack, sentBackWorld } from './support.mjs';

const CARD_PATCH = `gh api --method PATCH users/example-owner/projectsV2/1/items/${500000 + ISSUE}`;
const CONTAINED = `git merge-base --is-ancestor refs/heads/${BRANCH}`;
const KEPT = `${BRANCH} holds commits that pull request #${PR} does not, so its worktree and branch stay.`;
const AGAIN_WORDS = 'Rename it again.';

let world = null;

const keptIssues = () => Object.values(openState(world.context.stateDir).data.sentBackMerged ?? {}).map(({ issue }) => issue);

afterEach(async () => {
  await world?.service.close();
  world = null;
});

const failing = (line) => (built) => {
  built.github.failing.add(line);
  return () => built.github.failing.delete(line);
};

const REFUSALS = [
  { name: 'the PATCH of the card refused', refuse: failing(CARD_PATCH), extra: {} },
  {
    name: 'the card archived and its unarchive refused',
    refuse: (built) => {
      built.github.archived.add(ISSUE);
      built.github.unarchiveRefusal = 'refused by the test: unarchive';
      return () => { built.github.unarchiveRefusal = null; };
    },
    extra: { cardUnarchived: true },
  },
];

/** Runs a next that fails after the issue was opened again, asserts what it left, lifts the refusal and answers the next next. */
async function retried(built, refuse) {
  const lift = refuse(built);

  const failed = await built.next();

  const [{ reason, ...entry }, ...others] = failed.failed;
  assert.deepEqual([entry, others], [{ id: built.event.id, kind: 'send_back', issue: ISSUE }, []]);
  assert.equal(typeof reason, 'string');
  assert.equal(built.acked(), false);
  assert.equal(built.issue()[0], 'OPEN');
  assert.deepEqual(failed.merged, []);

  lift();
  return built.next();
}

for (const { name, refuse, extra } of REFUSALS) {
  test(`TC-retried-send-back-merged-01 a Send back that fails after the issue was opened again, with ${name}, answers its merged entry on the retry with the words once`, async () => {
    world = await sentBackWorld(PRESSED_BEFORE_NEXT);

    const result = await retried(world, refuse);

    assert.deepEqual(result.merged, [{ ...SENT_BACK, ...extra }]);
    assert.equal(result.sentBack, undefined);
    assert.deepEqual(result.failed, []);
    assertSentBack(world);
  });
}

test('TC-retried-send-back-merged-05 a Send back pressed after an earlier next ended the task, its row refused after the issue was opened again, brings the row back and answers its merged entry on the retry', async () => {
  world = await sentBackWorld(PRESSED_AFTER_END);
  world.service.state.refused.add('row');

  const failed = await world.next();

  assert.deepEqual(failed.failed.map(({ id, kind }) => [id, kind]), [[world.event.id, 'send_back']]);
  assert.equal(world.acked(), false);

  world.service.state.refused.delete('row');
  const result = await world.next();

  assert.deepEqual(result.merged, [SENT_BACK]);
  assert.equal(result.sentBack, undefined);
  assert.deepEqual([world.row(), world.card()[0]], ['todo', 'Todo']);
  assert.equal(world.comments().filter((text) => text === POSTED).length, 1);
});

test('TC-retried-send-back-merged-02 a retried Send back answers the worktree and the branch its first try kept, and tidies nothing again', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  world.github.failing.add(CONTAINED);

  const result = await retried(world, failing(CARD_PATCH));

  assert.deepEqual(result.merged, [{ ...SENT_BACK, worktreeNotRemoved: { path: world.worktree, reason: KEPT } }]);
  assert.deepEqual([world.folderStays(), world.branchDeleted(), world.pulledMain()], [true, false, 1]);
  assertSentBack(world);
});

test('TC-retried-send-back-merged-03 a retried Send back on an issue the owner opened again before the press stays a plain send back', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  world.github.issues[ISSUE].state = 'OPEN';

  const result = await retried(world, failing(CARD_PATCH));

  assert.deepEqual([result.sentBack, result.merged], [[{ issue: ISSUE, pr: PR }], []]);
  assert.deepEqual([world.folderStays(), world.pulledMain()], [true, 0]);
  assert.deepEqual(world.comments(), [POSTED]);
});

test('TC-retried-send-back-merged-04 a later Send back on the same card after the retried one is a plain send back', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  assert.deepEqual((await retried(world, failing(CARD_PATCH))).merged, [SENT_BACK]);
  assert.equal(world.acked(), true);
  world.service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: AGAIN_WORDS } });

  const result = await world.next();

  assert.deepEqual([result.merged, result.sentBack], [[], [{ issue: ISSUE, pr: PR }]]);
  assert.deepEqual(world.comments(), [POSTED, `Owner: send back (in Russian):\n\n${AGAIN_WORDS}`]);
});

test('the merged entry a failed Send back kept goes once its event is acknowledged', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  const lift = failing(CARD_PATCH)(world);

  await world.next();

  assert.deepEqual(keptIssues(), [ISSUE]);

  lift();
  assert.deepEqual((await world.next()).merged, [SENT_BACK]);
  assert.deepEqual(keptIssues(), []);
});

test('the merged entry a failed Send back kept stays while its event is pending, a note of its issue carried out beside it, and its retry answers it', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  const lift = failing(CARD_PATCH)(world);
  await world.next();
  world.service.addEvent('note', { issue: ISSUE, data: { text: AGAIN_WORDS } });

  const both = await world.next();

  assert.deepEqual([both.failed.map(({ kind }) => kind), both.notes.map(({ issue }) => issue)], [['send_back'], [ISSUE]]);
  assert.deepEqual(keptIssues(), [ISSUE]);

  lift();
  const result = await world.next();

  assert.deepEqual([result.merged, result.sentBack, result.failed], [[SENT_BACK], undefined, []]);
  assert.deepEqual([world.card()[0], world.acked(), keptIssues()], ['Todo', true, []]);
  assert.deepEqual(world.comments(), [POSTED, `Owner's note (in Russian):\n\n${AGAIN_WORDS}`]);
});

test('the merged entry a failed Send back kept goes once its event is no longer pending, though nothing acknowledged it here', async () => {
  world = await sentBackWorld(PRESSED_BEFORE_NEXT);
  failing(CARD_PATCH)(world);
  await world.next();
  assert.deepEqual(keptIssues(), [ISSUE]);
  world.service.state.events.find(({ id }) => id === world.event.id).acked = true;

  await world.next();

  assert.deepEqual(keptIssues(), []);
});
