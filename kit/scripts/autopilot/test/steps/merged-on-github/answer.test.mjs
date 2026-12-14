import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { ISSUE, ON_GITHUB, PR, REMOVED_ROW, mergedPull, mergedWorld } from './support.mjs';

const QUESTION = 'Which name?';
const OPTIONS = ['Keep the name (recommended)', 'Rename'];
const ITEM = { issue: ISSUE, answer: 'Rename', question: QUESTION, options: OPTIONS, issueClosed: true, decide: DECIDE };

let world;

afterEach(() => world.service.close());

async function askedWorld(start) {
  world = await mergedWorld(start);
  world.github.issues[ISSUE].state = 'OPEN';
  assert.equal((await world.ask(QUESTION, ...OPTIONS)).ok, true);
  world.github.issues[ISSUE].state = 'CLOSED';
}

const press = () => world.service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });

function assertAnsweredInPlace() {
  assert.deepEqual(world.github.comments.map(({ text }) => text).filter((text) => text.startsWith("Owner's answer:")), ["Owner's answer:\n\nRename"]);
  assert.equal(world.journal.includes(`board ${ISSUE} Todo`), false);
}

test('TC-merged-on-github-02 an answer pressed on a task merged on GitHub moves no card to Todo, and the same next ends the task', async () => {
  await askedWorld();
  const event = press();

  const result = await world.next();

  assert.deepEqual(result.answered, [ITEM]);
  assert.deepEqual(result.merged, [ON_GITHUB]);
  assert.deepEqual([result.removed, result.failed], [[], []]);
  assert.equal(event.acked, true);
  assert.equal(world.card()[0], 'Done');
  assertAnsweredInPlace();
});

test('TC-merged-on-github-02 an answer pressed on a closed issue with no pull request is acknowledged and leaves the card', async () => {
  await askedWorld({ pulls: {} });
  const event = press();

  const result = await world.next();

  assert.deepEqual(result.answered, [ITEM]);
  assert.deepEqual([result.merged, result.removed, result.failed], [[], [REMOVED_ROW], []]);
  assert.equal(event.acked, true);
  assert.equal(world.card()[0], 'Waiting for owner');
  assertAnsweredInPlace();
});

test('TC-merged-on-github-02 an answer given in the chat on a closed issue leaves the card', async () => {
  await askedWorld();

  const result = await steps.answered(world.context, [String(ISSUE), 'Rename']);

  assert.deepEqual(result, { ok: true, ...ITEM });
  assert.equal(world.card()[0], 'Waiting for owner');
  assertAnsweredInPlace();
});

test('an answer whose issue cannot be read stays with the service, and the next next carries it out', async () => {
  await askedWorld({ pulls: { [PR]: mergedPull({ state: 'CLOSED' }) } });
  const event = press();
  world.github.failing.add(`gh api repos/{owner}/{repo}/issues/${ISSUE}`);

  const refused = await world.next();

  assert.deepEqual([refused.answered, refused.failed.map(({ id, kind, issue }) => [id, kind, issue])], [[], [[event.id, 'answer', ISSUE]]]);
  assert.equal(event.acked, false);

  world.github.failing.clear();
  const result = await world.next();

  assert.deepEqual(result.answered, [ITEM]);
  assert.equal(event.acked, true);
  assertAnsweredInPlace();
});
