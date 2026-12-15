import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cardWrites } from '../../../support/board/card-writes.mjs';
import { ISSUE, ON_GITHUB, PR, mergedPull } from '../support.mjs';
import { SENT_BACK_WORDS, archivedWorld, issuesIn, sendBack } from '../../archived-card/comes-back/support.mjs';

const OTHER_PR = PR + 1;
const CLOSED_BY = `The send back of PR #${PR} came after PR #${OTHER_PR} closed this issue, so the issue stays closed.`;
const ISSUE_PATCH = `gh api --method PATCH repos/{owner}/{repo}/issues/${ISSUE}`;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

/** Closes issue 7012 as a merge of pull request 7206 on GitHub does, with 7205 closed unmerged and the label gone at the ready of 7206. */
function mergeOther(built) {
  built.github.pulls[PR].state = 'CLOSED';
  built.github.pulls[OTHER_PR] = mergedPull();
  Object.assign(built.github.issues[ISSUE], { state: 'CLOSED', labels: [] });
  built.github.commands.length = 0;
}

async function failedOnce(built) {
  const event = sendBack(built);
  built.github.unarchiveRefusal = 'refused by the test: unarchive';
  assert.deepEqual((await built.next()).failed.map(({ kind }) => kind), ['send_back']);
  return event;
}

async function answeredAgain(built) {
  const event = await failedOnce(built);
  built.github.unarchiveRefusal = null;
  return event;
}

const patches = (built) => built.github.commands.filter((line) => line.startsWith(ISSUE_PATCH));

const posted = (built) => [SENT_BACK_WORDS, CLOSED_BY].map((text) => built.comments().filter((comment) => comment === text).length);

/** Asserts the Send back left the issue closed with the words and the line naming 7206 once, and the merge of 7206 ended the task. */
function assertEndedByOther(built, event, result, archived) {
  assert.deepEqual(result.failed, []);
  assert.equal(built.acked(event), true);
  assert.deepEqual(built.issue(), ['CLOSED', []]);
  assert.deepEqual(patches(built), []);
  assert.deepEqual(posted(built), [1, 1]);
  assert.deepEqual(result.sentBack, [{ issue: ISSUE, pr: PR, closedBy: OTHER_PR }]);
  assert.deepEqual(issuesIn(result.reopened), []);
  assert.deepEqual(result.merged, [{ ...ON_GITHUB, pr: OTHER_PR, ...(archived ? { cardArchived: true } : {}) }]);
  assert.equal(built.row(), null);
  assert.deepEqual([built.archived(), built.card()[0]], archived ? [true, 'Waiting for owner'] : [false, 'Done']);
}

/** Asserts a second next fails nothing, posts nothing and sends no PATCH of the issue. */
async function assertQuietAgain(built) {
  const comments = built.comments().length;

  const again = await built.next();

  assert.deepEqual(again.failed, []);
  assert.deepEqual(patches(built), []);
  assert.equal(built.comments().length, comments);
  assert.deepEqual(built.issue(), ['CLOSED', []]);
}

const EXAMPLES = [
  { name: 'that failed once on its archived card, the unarchive still refused', archived: true, arrange: failedOnce },
  { name: 'that failed once on its archived card, the unarchive answered again', archived: true, arrange: answeredAgain },
  { name: 'never tried before', archived: false, arrange: async (built) => sendBack(built) },
];

for (const { name, archived, arrange } of EXAMPLES) {
  test(`TC-send-back-other-pr-closed-01 a Send back of PR 7205 ${name}, on an issue PR 7206 closed since, keeps it closed and 7206 ends the task`, async () => {
    world = await archivedWorld({ archived });
    const event = await arrange(world);
    mergeOther(world);

    const result = await world.next();

    assertEndedByOther(world, event, result, archived);
    await assertQuietAgain(world);
  });
}

test('TC-send-back-other-pr-closed-04 a Send back whose read of what closed the issue is refused leaves the issue closed with the words on it once and the event waiting, and the next next ends it with nothing after', async () => {
  world = await archivedWorld({ archived: false });
  const event = sendBack(world);
  mergeOther(world);
  world.github.limitOut = true;

  const failed = await world.next();

  const [{ reason, ...entry }, ...others] = failed.failed;
  assert.deepEqual([entry, others], [{ id: event.id, kind: 'send_back', issue: ISSUE }, []]);
  assert.equal(typeof reason, 'string');
  assert.equal(world.acked(event), false);
  assert.deepEqual(world.issue(), ['CLOSED', []]);
  assert.deepEqual(patches(world), []);
  assert.deepEqual(posted(world), [1, 0]);
  assert.deepEqual(cardWrites(world.github.commands), []);
  assert.deepEqual(failed.merged, []);
  assert.equal(world.row(), 'owner');

  world.github.limitOut = false;
  const result = await world.next();

  assertEndedByOther(world, event, result, false);
  await assertQuietAgain(world);
});
