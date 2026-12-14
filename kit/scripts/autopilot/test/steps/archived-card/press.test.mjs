import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ARCHIVED_WRITE } from '../../support/board/fake-board.mjs';
import { BRANCH, ISSUE, PR, PRESSED, mergedWorld } from '../merged-on-github/support.mjs';

let world;

afterEach(() => world.service.close());

test('TC-close-archived-card-01 a merge pressed in the bot on a task with an archived card ends it, says so and leaves the card where it stood', async () => {
  world = await mergedWorld();
  world.github.archived.add(ISSUE);
  world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });

  const result = await world.next();

  assert.deepEqual(result.merged, [{ pr: PR, issue: ISSUE, sha: 'abc1234', pulled: true, ledger: { ok: true, marked: 0 }, cardArchived: true }]);
  assert.equal('agent' in result.merged[0], false);
  assert.deepEqual([result.failed, result.removed], [[], []]);
  assert.deepEqual(world.journal.filter((line) => !line.startsWith('ack')), ['git pull', 'worktree removed flutter-pause-upload', `branch deleted ${BRANCH}`, `row ${ISSUE} removed`]);
  assert.deepEqual(world.card(), ['Waiting for owner', 'flutter']);
  assert.equal(world.journal.some((line) => line.includes(ARCHIVED_WRITE)), false);

  const again = await world.next();

  assert.deepEqual([again.merged, again.failed], [[], []]);
});
