import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { ISSUE, PARTIAL, listedIn, ownerWorld } from './support.mjs';

let world;
let runJournal;

beforeEach(async () => {
  world = await ownerWorld();
  runJournal = startJournal(world.context.root);
});

afterEach(() => world.service.close());

const skipped = () => readEvents(eventsPathOf(runJournal)).events.filter(({ event }) => event === 'skipped');

test('TC-skipped-event-01 a skip is logged with its issue and pull request and still listed in the answer', async () => {
  world.service.addEvent('skip', { issue: ISSUE, pr: PARTIAL });

  const result = await steps.next(world.context);

  assert.deepEqual(result.skipped, [{ issue: ISSUE, pr: PARTIAL }]);
  assert.deepEqual(skipped().map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: PARTIAL }]);
});

test('TC-skipped-event-02 a skip with no issue is logged without an issue key', async () => {
  world.service.addEvent('skip', { pr: PARTIAL });

  const result = await steps.next(world.context);

  assert.deepEqual(result.skipped, [{ issue: null, pr: PARTIAL }]);
  const [entry] = skipped();
  assert.equal(skipped().length, 1);
  assert.equal('issue' in entry, false);
  assert.equal(entry.pr, PARTIAL);
});

test('TC-skipped-event-02 a skip listed again after a failed acknowledgement is logged once', async () => {
  world.service.state.failingAcks = 1;
  world.service.addEvent('skip', { issue: ISSUE, pr: PARTIAL });

  await steps.next(world.context);
  const second = await steps.next(world.context);

  assert.deepEqual(listedIn(second), { skipped: [{ issue: ISSUE, pr: PARTIAL, again: true }] });
  assert.equal(skipped().length, 1);
});
