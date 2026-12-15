import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../../skill.mjs';
import { ISSUE, PR, PRESSED, mergedPull } from '../../merged-on-github/support.mjs';
import { PRESSED_AFTER_END, SENT_BACK, assertSentBack, reopenedIn, sentBackWorld } from '../../merged-on-github/sent-back/support.mjs';
import { archivedWorld, issuesIn } from './support.mjs';

const STAYS_OPEN = `PR #${PR} is merged, and the issue stays open for the rest of its work.`;

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

async function handedOverWorld(from) {
  const built = await archivedWorld({ archived: false, pull: mergedPull({ closes: [] }) });
  if (from === 'blocked') {
    assert.equal((await steps.status(built.context, [String(ISSUE), 'blocked'])).ok, true);
    assert.equal((await built.ask('Merge the part that is done?', 'Yes (recommended)')).ok, true);
  }
  assert.equal(built.card()[0], 'Waiting for owner');
  built.github.archived.add(ISSUE);
  return built;
}

const HANDED_OVER = [
  { from: 'todo', column: 'Todo', list: 'todo' },
  { from: 'blocked', column: 'Blocked', list: 'blocked' },
];

for (const { from, column, list } of HANDED_OVER) {
  test(`TC-archived-card-comes-back-02 a Merge that leaves the issue open on a card archived after a handover from ${from} brings it back to ${column}`, async () => {
    world = await handedOverWorld(from);
    const event = world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });

    const result = await world.next();

    assert.deepEqual(result.merged, [{ pr: PR, issue: ISSUE, sha: 'abc1234', pulled: true, stillOpen: true, status: from, cardUnarchived: true }]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual([world.archived(), world.card()[0], world.row(), world.acked(event)], [false, column, from, true]);
    assert.deepEqual(world.comments().filter((text) => text.startsWith('PR #')), [STAYS_OPEN]);
    assert.deepEqual(issuesIn(result[list]), [ISSUE]);
  });
}

test('TC-archived-card-comes-back-03 a Send back of a task merged on GitHub, ended and then archived, reopens it and brings the card back to Todo', async () => {
  world = await sentBackWorld(PRESSED_AFTER_END);
  assert.equal(world.card()[0], 'Done');
  world.github.archived.add(ISSUE);

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...SENT_BACK, cardUnarchived: true }]);
  assert.deepEqual(result.failed, []);
  assertSentBack(world);
  assert.equal(world.github.archived.has(ISSUE), false);
  assert.deepEqual(reopenedIn(result), [ISSUE]);
});
