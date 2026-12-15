import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config } from '../../../config/active.mjs';
import { ISSUE, ON_GITHUB, PR, PRESSED, mergedPull, mergedWorld, refusedCommand, wrapRunner } from '../merged-on-github/support.mjs';

const { onGitHub, ...FROM_THE_BOT } = ON_GITHUB;
const ITEM_BASE = 500000;
const closing = (...refs) => `Closes ${refs.map((ref) => `${typeof ref === 'number' ? '#' : ''}${ref}`).join(', ')}`;
const BODY = closing(ISSUE, 7016);

let world;

afterEach(() => world.service.close());

function arranged({ closes = [ISSUE, 7016], body = BODY, cards = { 7016: 'Backlog' }, closed = Object.keys(cards).map(Number) } = {}) {
  return mergedWorld({ pulls: { [PR]: mergedPull({ closes, body }) } }).then((made) => {
    world = made;
    for (const [number, column] of Object.entries(cards)) {
      world.github.board.set(Number(number), column);
      world.github.agents.set(Number(number), 'core');
    }
    for (const number of closed) world.github.issues[number] = { state: 'CLOSED', labels: [] };
    return world;
  });
}

const press = () => world.service.addEvent('merge', { issue: ISSUE, pr: PR, data: PRESSED });
const cardOf = (number) => [world.github.board.get(number), world.github.agents.get(number) ?? null];
const writesTo = (number) => world.github.commands.filter((line) => line.includes(`/items/${ITEM_BASE + number}`) && line.includes('PATCH'));

for (const { name, open } of [{ name: 'closed', open: false }, { name: 'still open before the merge is read', open: true }]) {
  test(`TC-merge-closes-every-issue-01 a press that merges a pull request closing its task's issue (${name}) and 7016 moves the card of 7016 to Done`, async () => {
    await arranged();
    if (open) world.github.issues[ISSUE].state = 'OPEN';
    press();

    const result = await world.next();

    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.merged, [{ ...FROM_THE_BOT, alsoClosed: [7016] }]);
    assert.deepEqual([world.card(), cardOf(7016)], [['Done', null], ['Done', null]]);
  });
}

test('TC-merge-closes-every-issue-02 a pull request merged on GitHub that closes 7012 and 7016 moves the card of 7016 to Done', async () => {
  await arranged();

  const result = await world.next();

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.merged, [{ ...ON_GITHUB, alsoClosed: [7016] }]);
  assert.deepEqual([world.card(), cardOf(7016)], [['Done', null], ['Done', null]]);
});

test('TC-merge-closes-every-issue-03 an issue still open, one of another repository and one with no card are left as they are and the task ends', async () => {
  await arranged({
    closes: [ISSUE, 7031, { number: 7032, repository: 'other/repo' }, 7033],
    body: closing(ISSUE, 7031, 'other/repo#7032', 7033),
    cards: { 7031: 'Todo', 7032: 'Backlog' },
    closed: [7032, 7033],
  });
  press();

  const result = await world.next();

  assert.deepEqual(result.failed, []);
  assert.deepEqual(result.merged, [FROM_THE_BOT]);
  assert.deepEqual([world.card()[0], cardOf(7031)[0], cardOf(7032)[0]], ['Done', 'Todo', 'Backlog']);
  assert.deepEqual([7031, 7032, 7033].map((number) => writesTo(number)), [[], [], []]);
});

test('TC-merge-closes-every-issue-04 a card of another issue that does not move is reported and the merge of the task goes on', async (t) => {
  await arranged({ closes: [ISSUE, 7041, 7042], body: closing(ISSUE, 7041, 7042), cards: { 7041: 'Backlog', 7042: 'Backlog' } });
  wrapRunner(t, (answer, { line }) => (line.includes('PATCH') && line.includes(`/items/${ITEM_BASE + 7041}`) ? refusedCommand('refused by the test') : answer()));
  const event = press();

  const result = await world.next();

  assert.deepEqual(result.failed, []);
  const [entry] = result.merged;
  assert.deepEqual([entry.issue, entry.alsoClosed], [ISSUE, [7042]]);
  assert.deepEqual(entry.alsoNotMoved.map(({ issue }) => issue), [7041]);
  assert.match(entry.alsoNotMoved[0].reason, /did not move to Done/);
  assert.deepEqual([world.card()[0], cardOf(7041)[0], cardOf(7042)[0]], ['Done', 'Backlog', 'Done']);
  assert.equal(world.service.state.events.find(({ id }) => id === event.id).acked, true);
});

function countClosingReads(t) {
  let reads = 0;
  wrapRunner(t, (answer, { options }) => {
    if ((options?.input ?? '').includes('closingIssuesReferences')) reads += 1;
    return answer();
  });
  return () => reads;
}

const touching = (number) => world.github.commands.filter((line) => line.includes(`/items/${ITEM_BASE + number}`) || line.includes(`issues/${number}`));

test('TC-merge-closes-every-issue-05 a pull request that closes only its own issue reads no closing issues and no other card, and a card already in Done is not written again', async (t) => {
  await arranged({ closes: [ISSUE], body: closing(ISSUE) });
  const closingReads = countClosingReads(t);
  press();

  const only = await world.next();

  assert.deepEqual(only.merged, [FROM_THE_BOT]);
  assert.equal(closingReads(), 0);
  assert.deepEqual(touching(7016), []);
  await world.service.close();

  await arranged({ cards: { 7016: 'Done' } });
  world.github.agents.delete(7016);
  press();

  const done = await world.next();

  assert.deepEqual(done.merged, [FROM_THE_BOT]);
  assert.deepEqual(writesTo(7016), []);
});

test('TC-merge-closes-every-issue-04 a card that moved to Done whose Agent is not cleared is reported in alsoNotMoved with the reason and not in alsoClosed', async (t) => {
  await arranged();
  let writes = 0;
  wrapRunner(t, (answer, { line }) => (line.includes('PATCH') && line.includes(`/items/${ITEM_BASE + 7016}`) && (writes += 1) === 2 ? refusedCommand('agent refused by the test') : answer()));
  press();

  const result = await world.next();

  const [entry] = result.merged;
  assert.equal(entry.alsoClosed, undefined);
  assert.deepEqual(entry.alsoNotMoved.map(({ issue }) => issue), [7016]);
  assert.match(entry.alsoNotMoved[0].reason, /Agent was not cleared/);
});

test('a pull request whose body names the other issue by its URL is read for the issues it closes', async () => {
  await arranged({ body: `Closes https://github.com/o/r/issues/${ISSUE} and https://github.com/o/r/issues/7016` });
  press();

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...FROM_THE_BOT, alsoClosed: [7016] }]);
});

test('a closing issue whose repository is written in another letter case than the configuration is still moved to Done', async () => {
  await arranged({ closes: [ISSUE, { number: 7016, repository: config().repository.toUpperCase() }] });
  press();

  const result = await world.next();

  assert.deepEqual(result.merged, [{ ...FROM_THE_BOT, alsoClosed: [7016] }]);
});
