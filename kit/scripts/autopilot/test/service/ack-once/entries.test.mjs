import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { REST_CARD_WRITE } from '../../support/board/card-writes.mjs';
import { ISSUE, NOTE, cutNextAt, listedIn, ownerWorld } from './support.mjs';

const AT = '2026-10-20T09:00:00.000Z';
const LATER = '2026-10-21T09:00:00.000Z';
const ANSWER = { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } };
const ANSWERED = { issue: ISSUE, answer: 'Rename', decide: DECIDE };

let world;

beforeEach(async () => {
  world = await ownerWorld();
});

afterEach(() => world.service.close());

async function leaveEntryOfNote() {
  world.service.addEvent('note', { at: AT, data: { text: NOTE } });
  await cutNextAt(world.context, 'reportLimits');
  assert.deepEqual(world.state().carried, { 1: { kind: 'note', at: AT, reports: { notes: [{ at: AT, issue: null, text: NOTE }] } } });
  world.service.state.events.length = 0;
}

test('an entry whose list is not an array is dropped and holds up no event', async () => {
  mkdirSync(world.context.stateDir, { recursive: true });
  writeFileSync(world.file, JSON.stringify({ ...world.state(), carried: { 9: { kind: 'note', at: AT, reports: { notes: 5 } } } }));
  const event = world.service.addEvent('note', { at: LATER, data: { text: NOTE } });

  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [{ at: LATER, issue: null, text: NOTE }] });
  assert.deepEqual(result.failed, []);
  assert.equal(event.acked, true);
  assert.equal('carried' in world.state(), false);
});

test('an answer whose card move was refused is failed without carriedOut, leaves no entry and is carried out by the next next', async () => {
  const event = world.service.addEvent('answer', ANSWER);
  world.github.failing.add(REST_CARD_WRITE);

  const refused = await steps.next(world.context);

  assert.deepEqual(refused.failed, [{ id: 1, kind: 'answer', issue: ISSUE, reason: `The card of issue ${ISSUE} did not move to Todo.` }]);
  assert.deepEqual(listedIn(refused), {});
  assert.equal(event.acked, false);
  assert.equal('carried' in world.state(), false);

  world.github.failing.clear();
  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { answered: [ANSWERED] });
  assert.deepEqual(result.failed, []);
  assert.deepEqual(world.card(), ['Todo', 'todo']);
});

test('an entry left by a note does not hide a later note with its id', async () => {
  await leaveEntryOfNote();
  const later = world.service.addEvent('note', { id: 1, at: LATER, data: { text: 'Then the long ones.' } });

  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [{ at: AT, issue: null, text: NOTE }, { at: LATER, issue: null, text: 'Then the long ones.' }] });
  assert.deepEqual(result.failed, []);
  assert.equal(later.acked, true);
  assert.equal('carried' in world.state(), false);
});

test('an entry left by a note does not hide an answer with its id and its time', async () => {
  await leaveEntryOfNote();
  const answer = world.service.addEvent('answer', { ...ANSWER, id: 1, at: AT });

  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [{ at: AT, issue: null, text: NOTE }], answered: [ANSWERED] });
  assert.deepEqual(result.failed, []);
  assert.equal(answer.acked, true);
  assert.deepEqual(world.card(), ['Todo', 'todo']);
  assert.equal('carried' in world.state(), false);
});
