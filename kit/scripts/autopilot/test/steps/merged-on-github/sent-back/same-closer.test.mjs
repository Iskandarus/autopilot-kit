import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ISSUE, PR } from '../support.mjs';
import { SENT_BACK_WORDS, archivedWorld, assertBack, sendBack } from '../../archived-card/comes-back/support.mjs';
import { PRESSES, SENT_BACK, assertSentBack, reopenedIn, sentBackWorld } from './support.mjs';

let world = null;

afterEach(async () => {
  await world?.service.close();
  world = null;
});

for (const press of PRESSES) {
  test(`TC-send-back-other-pr-closed-02 a Send back of PR 7205 ${press.name}, the pull request that closed the issue, opens it again as before`, async () => {
    world = await sentBackWorld(press);
    world.github.issues[ISSUE].closer = PR;

    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.merged, [SENT_BACK]);
    assertSentBack(world);
    assert.deepEqual(reopenedIn(result), [ISSUE]);
    assert.equal(result.sentBack, undefined);
  });
}

const CLOSERS = [
  { name: 'by hand', closer: null },
  { name: 'by a commit pushed to main', closer: 'commit' },
];

for (const { name, closer } of CLOSERS) {
  test(`TC-send-back-other-pr-closed-03 a Send back of PR 7205 on an issue closed ${name} opens it again as before`, async () => {
    world = await archivedWorld({ archived: false });
    Object.assign(world.github.issues[ISSUE], { state: 'CLOSED', closer });
    const event = sendBack(world);

    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assert.deepEqual(world.issue(), ['OPEN', ['reopened']]);
    assert.deepEqual(world.comments(), [SENT_BACK_WORDS]);
    assertBack(world, event);
    assert.deepEqual(result.sentBack, [{ issue: ISSUE, pr: PR }]);
    assert.deepEqual(reopenedIn(result), [ISSUE]);
  });
}
