import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cutNextAt } from '../../service/ack-once/support.mjs';
import { steps } from '../../../skill.mjs';
import { BRANCH, ISSUE, ON_GITHUB, OTHER, OTHER_ROW, PR, PRESSED, REMOVED_ROW, mergedPull, mergedWorld, refusedCommand, wrapRunner } from './support.mjs';

const { onGitHub, ...FROM_THE_BOT } = ON_GITHUB;

let world;

afterEach(() => world.service.close());

const press = () => world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });

const isClosingRead = ({ options }) => (options?.input ?? '').includes('closingIssuesReferences');

const isPullRead = ({ line }) => line === `gh api repos/{owner}/{repo}/pulls/${PR}`;

test('TC-merged-on-github-06 a merge event whose issue is closed already is in merged of the first next, tidied once and not in removed', async () => {
  world = await mergedWorld();
  press();

  const result = await world.next();

  assert.deepEqual(result.merged, [FROM_THE_BOT]);
  assert.deepEqual([result.removed, result.failed], [[], []]);
  assert.deepEqual([world.listed(), world.pulledMain()], [0, 1]);
  assert.deepEqual([world.card(), world.folderStays(), world.branchDeleted()], [['Done', null], false, true]);
  assert.deepEqual([world.rows(), world.logged()], [[], [[ISSUE, PR]]]);
});

for (const [name, issue, lists, isRefused] of [['with the issue of its card', ISSUE, 0, isPullRead], ['made by text, without an issue', null, 1, isClosingRead]]) {
  test(`TC-merged-on-github-06 a merge event ${name} that fails keeps the task to itself until the next next`, async (t) => {
    world = await mergedWorld();
    const event = world.service.addEvent('merge', { issue, pr: PR, data: PRESSED });
    let refusing = true;
    wrapRunner(t, (answer, call) => (refusing && isRefused(call) ? refusedCommand('refused by the test') : answer()));

    const failed = await world.next();

    assert.deepEqual(failed.failed.map(({ id, kind }) => [id, kind]), [[event.id, 'merge']]);
    assert.deepEqual([failed.merged, failed.removed, world.rows()], [[], [], [ISSUE]]);
    assert.deepEqual([world.listed(), world.pulledMain(), world.folderStays()], [lists, 0, true]);

    refusing = false;
    const result = await world.next();

    assert.deepEqual([result.merged, result.removed, result.failed], [[FROM_THE_BOT], [], []]);
    assert.equal(world.card()[0], 'Done');
  });
}

test('TC-merged-on-github-06 a merge event that comes after the tidy-up is listed once and leaves the card in Done', async () => {
  world = await mergedWorld();
  assert.deepEqual((await world.next()).merged, [ON_GITHUB]);
  press();

  const result = await world.next();

  assert.deepEqual([result.merged, result.removed, result.failed], [[FROM_THE_BOT], [], []]);
  assert.equal(world.card()[0], 'Done');
});

test('TC-merged-on-github-06 a row refused after the tidy-up answers ok false with the merge, and the merge does not come again', async (t) => {
  world = await mergedWorld({ otherRow: true });
  const route = `PATCH /api/roadmap/rows/${OTHER}`;
  world.service.state.unanswered.add(route);
  const warn = t.mock.method(console, 'warn', (line) => { throw new Error(line); });

  const refused = await world.next();

  assert.equal(refused.ok, false);
  assert.match(refused.reason, new RegExp(`${route} answered 503`));
  assert.deepEqual([refused.merged, refused.failed], [[ON_GITHUB], []]);

  warn.mock.restore();
  world.service.state.unanswered.delete(route);
  const result = await world.next();

  assert.deepEqual([result.merged, result.removed], [[], []]);
  assert.equal(world.pulledMain(), 1);
});

test('TC-merged-on-github-06 a merge tidied up by a next that was cut after it is listed by the next one, with main pulled once', async () => {
  world = await mergedWorld({ otherRow: true });
  await cutNextAt(world.context, 'setRowStatus');
  assert.equal(world.card()[0], 'Done');

  const result = await world.next({ service: world.service.client() });

  assert.deepEqual([result.merged, result.removed, result.failed], [[ON_GITHUB], [], []]);
  assert.equal(world.pulledMain(), 1);
  assert.deepEqual((await world.next()).merged, []);
});

test('two closed issues begun on one branch list its pull request once, and the second is in removed', async () => {
  world = await mergedWorld({ otherRow: true });
  await steps.begin(world.context, [String(OTHER), BRANCH]);
  world.github.issues[OTHER].state = 'CLOSED';

  const result = await world.next();

  assert.deepEqual([result.merged.map(({ pr }) => pr), result.removed, result.failed], [[PR], [OTHER_ROW], []]);
  assert.deepEqual([world.rows(), world.pulledMain()], [[], 1]);
});

test('a task closed after a press that left its issue open is in removed beside the entry of that press', async () => {
  world = await mergedWorld({ pulls: { [PR]: mergedPull({ closes: [] }) } });
  world.github.issues[ISSUE].state = 'OPEN';
  world.service.state.failingAcks = 1;
  press();
  await world.next();
  world.github.issues[ISSUE].state = 'CLOSED';

  const result = await world.next();

  assert.deepEqual(result.merged.map(({ pr, issue, stillOpen }) => [pr, issue, stillOpen]), [[PR, ISSUE, true]]);
  assert.deepEqual([result.removed, result.failed, world.rows()], [[REMOVED_ROW], [], []]);
});

test('a merge tidied up by a next that was cut and then told by its event is listed once, as the event says', async () => {
  world = await mergedWorld({ otherRow: true });
  await cutNextAt(world.context, 'setRowStatus');
  press();

  const result = await world.next({ service: world.service.client() });

  assert.deepEqual([result.merged, result.failed], [[FROM_THE_BOT], []]);
  assert.deepEqual((await world.next()).merged, []);
});
