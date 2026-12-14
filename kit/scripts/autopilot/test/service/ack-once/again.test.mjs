import { HOME } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { ACK_FAILED, ISSUE, MERGED, NOTE, PARTIAL, cutNextAt, listedIn, ownerWorld } from './support.mjs';

const THRESHOLDS = join(HOME, '.claude', 'autopilot-thresholds.json');
const IN_PROGRESS = ['In progress', 'progress'];

let world;
let runJournal;

beforeEach(async () => {
  world = await ownerWorld();
  runJournal = startJournal(world.context.root);
});

afterEach(async () => {
  rmSync(THRESHOLDS, { force: true });
  await world.service.close();
});

const loggedTimes = (name) => readEvents(eventsPathOf(runJournal)).events.filter(({ event }) => event === name).length;
const thresholds = () => JSON.parse(readFileSync(THRESHOLDS, 'utf8'));
const stillInProgress = () => assert.deepEqual(world.card(), IN_PROGRESS);

const EXAMPLES = [
  {
    kind: 'answer',
    fields: { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } },
    lists: () => ({ answered: [{ issue: ISSUE, answer: 'Rename', decide: DECIDE }] }),
    act: () => world.beginTask(),
    stands: () => {
      stillInProgress();
      assert.equal(loggedTimes('answered'), 1);
    },
  },
  {
    kind: 'send_back',
    fields: { issue: ISSUE, pr: PARTIAL, data: { text: 'Rename the button.' } },
    lists: () => ({}),
    act: () => world.beginTask(),
    stands: () => {
      stillInProgress();
      assert.equal(loggedTimes('sent_back'), 1);
    },
  },
  {
    kind: 'merge',
    fields: { issue: ISSUE, pr: PARTIAL, data: MERGED },
    lists: () => ({ merged: [{ pr: PARTIAL, issue: ISSUE, sha: 'abc1234', pulled: true, stillOpen: true, status: 'todo' }] }),
    act: () => world.beginTask(),
    stands: () => {
      stillInProgress();
      assert.equal(world.journal.filter((line) => line === 'git pull').length, 1);
    },
  },
  {
    kind: 'limit',
    fields: { data: { window: '7d', percent: 70 } },
    lists: () => ({}),
    comments: 0,
    act: () => {
      assert.equal(thresholds()['7d'], 70);
      return steps.limit(world.context, ['7d', '50']);
    },
    stands: () => assert.equal(thresholds()['7d'], 50),
  },
  {
    kind: 'note',
    fields: { data: { text: NOTE } },
    lists: ({ at }) => ({ notes: [{ at, issue: null, text: NOTE }] }),
    comments: 0,
    act: () => {},
    stands: () => {},
  },
];

const withAgain = (lists) => Object.fromEntries(Object.entries(lists).map(([name, items]) => [name, items.map((item) => ({ ...item, again: true }))]));

for (const { kind, fields, lists, act, stands, comments = 1 } of EXAMPLES) {
  test(`TC-ack-once-01 the ${kind} whose acknowledgement failed is only acknowledged and listed again, and what the Lead did meanwhile stands`, async () => {
    writeFileSync(THRESHOLDS, JSON.stringify({ '5h': 20, '7d': 20 }));
    world.service.state.failingAcks = 1;
    const event = world.service.addEvent(kind, fields);

    const first = await steps.next(world.context);

    assert.deepEqual(listedIn(first), lists(event));
    assert.deepEqual(first.failed, [{ id: 1, kind, issue: fields.issue ?? null, reason: ACK_FAILED, carriedOut: true }]);
    assert.equal(event.acked, false);

    await act();
    const second = await steps.next(world.context);

    assert.deepEqual(second.failed, []);
    assert.deepEqual(listedIn(second), withAgain(lists(event)));
    assert.equal(event.acked, true);
    stands();
    assert.equal(world.github.comments.length, comments);

    const third = await steps.next(world.context);

    assert.deepEqual([listedIn(third), third.failed], [{}, []]);
    assert.equal('carried' in world.state(), false);
  });
}

test('TC-ack-once-05 an event the service took as acknowledged, though its answer was lost, is not listed by the next next', async () => {
  const event = world.service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });
  const { service } = world.context;
  const ack = async (id) => {
    await service.ack(id);
    throw new Error('The answer was lost in the test.');
  };

  const first = await steps.next({ ...world.context, service: { ...service, ack } });

  assert.equal(event.acked, true);
  assert.deepEqual(first.answered, [{ issue: ISSUE, answer: 'Rename', decide: DECIDE }]);
  assert.deepEqual(first.failed, [{ id: 1, kind: 'answer', issue: ISSUE, reason: 'The answer was lost in the test.', carriedOut: true }]);
  assert.deepEqual(Object.keys(world.state().carried), ['1']);

  const second = await steps.next(world.context);

  assert.deepEqual([listedIn(second), second.failed], [{}, []]);
  assert.equal('carried' in world.state(), false);
});

test('TC-ack-once-05 an entry left by a note does not hide an answer with its id from a service that counts from 1 again', async () => {
  const note = world.service.addEvent('note', { at: '2026-10-20T09:00:00.000Z', data: { text: NOTE } });
  await cutNextAt(world.context, 'reportLimits');
  assert.equal(note.acked, true);
  world.service.state.events.length = 0;
  const answer = world.service.addEvent('answer', { id: 1, at: '2026-10-21T09:00:00.000Z', issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } });

  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [{ at: note.at, issue: null, text: NOTE }], answered: [{ issue: ISSUE, answer: 'Rename', decide: DECIDE }] });
  assert.deepEqual(result.failed, []);
  assert.equal(answer.acked, true);
  assert.deepEqual(world.card(), ['Todo', 'todo']);
  assert.deepEqual(world.github.comments.map(({ text }) => text), ["Owner's answer:\n\nRename"]);
  assert.equal('carried' in world.state(), false);
});
