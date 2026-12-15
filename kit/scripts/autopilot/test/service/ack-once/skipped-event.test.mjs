import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { markPosted } from '../../../service/state.mjs';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { CLOSING, ISSUE, listedIn, ownerWorld } from './support.mjs';

let world;
let runJournal;

beforeEach(async () => {
  world = await ownerWorld();
  runJournal = startJournal(world.context.root);
});

afterEach(() => world.service.close());

const skipped = () => readEvents(eventsPathOf(runJournal)).events.filter(({ event }) => event === 'skipped');

test('TC-skipped-event-01 a skip is logged with its issue and pull request and still listed in the answer', async () => {
  world.service.addEvent('skip', { issue: ISSUE, pr: CLOSING });

  const result = await steps.next(world.context);

  assert.deepEqual(result.skipped, [{ issue: ISSUE, pr: CLOSING }]);
  assert.deepEqual(skipped().map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: CLOSING }]);
});

test('TC-skipped-event-02 a skip with no issue is logged without an issue key', async () => {
  markPosted(world.context.stateDir, `question ${ISSUE} mark`);
  world.service.addEvent('skip', { pr: CLOSING });

  const result = await steps.next(world.context);

  assert.deepEqual(result.skipped, [{ issue: null, pr: CLOSING }]);
  const [entry] = skipped();
  assert.equal(skipped().length, 1);
  assert.equal('issue' in entry, false);
  assert.equal(entry.pr, CLOSING);
  assert.deepEqual(Object.keys(world.state().posted), [`question ${ISSUE} mark`]);
});

test('TC-skipped-event-02 a skip listed again after a failed acknowledgement is logged once', async () => {
  world.service.state.failingAcks = 1;
  world.service.addEvent('skip', { issue: ISSUE, pr: CLOSING });

  await steps.next(world.context);
  const second = await steps.next(world.context);

  assert.deepEqual(listedIn(second), { skipped: [{ issue: ISSUE, pr: CLOSING, again: true }] });
  assert.equal(skipped().length, 1);
});

test('a skip whose event cannot be written is still acknowledged and listed', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  mkdirSync(eventsPathOf(runJournal));
  world.service.addEvent('skip', { issue: ISSUE, pr: CLOSING });

  const result = await steps.next(world.context);

  assert.deepEqual(result.skipped, [{ issue: ISSUE, pr: CLOSING }]);
  assert.equal(world.acks().length, 1);
  assert.match(warn.mock.calls[0].arguments[0], /skipped event of PR 7205 was not written/);
});
