import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { CLOSING, ISSUE, MERGED, NOTE, cutNextAt, listedIn, ownerWorld } from './support.mjs';

const QUESTION = 'Close it now?';
const OPTIONS = ['Close it (recommended)', 'Keep it open'];

let world;

beforeEach(async () => {
  world = await ownerWorld();
});

afterEach(() => world.service.close());

const nextWithFreshClient = () => steps.next({ ...world.context, service: world.service.client() });

test('TC-ack-once-02 an answer cut at its acknowledgement comes whole with the next next, which moves and posts nothing', async () => {
  assert.equal((await steps.ask(world.context, [String(ISSUE), QUESTION, ...OPTIONS])).ok, true);
  const event = world.service.addEvent('answer', { issue: ISSUE, data: { kind: 'option', option: 1, text: OPTIONS[1] } });
  await cutNextAt(world.context, 'ack');
  assert.deepEqual(world.card(), ['Todo', 'todo']);
  await world.beginTask();

  const result = await nextWithFreshClient();

  assert.deepEqual(listedIn(result), { answered: [{ issue: ISSUE, answer: OPTIONS[1], question: QUESTION, options: OPTIONS, decide: DECIDE }] });
  assert.deepEqual(result.failed, []);
  assert.equal(event.acked, true);
  assert.deepEqual(world.card(), ['In progress', 'progress']);
  assert.deepEqual(world.github.comments.map(({ text }) => text).filter((text) => text.startsWith("Owner's answer:")), [`Owner's answer:\n\n${OPTIONS[1]}`]);
  assert.deepEqual(['questions', 'carried'].filter((key) => key in world.state()), []);
});

const ACKED = [
  {
    kind: 'answer',
    fields: { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } },
    lists: () => ({ answered: [{ issue: ISSUE, answer: 'Rename', decide: DECIDE }] }),
  },
  {
    kind: 'merge',
    fields: { issue: ISSUE, pr: CLOSING, data: MERGED },
    lists: () => ({ merged: [{ pr: CLOSING, issue: ISSUE, sha: 'abc1234', pulled: true, ledger: { ok: true, marked: 0 } }] }),
  },
  {
    kind: 'note',
    fields: { data: { text: NOTE } },
    lists: ({ at }) => ({ notes: [{ at, issue: null, text: NOTE }] }),
  },
];

for (const [where, call] of [['the report of the limits', 'reportLimits'], ['the read of the roadmap', 'roadmap']]) {
  for (const { kind, fields, lists } of ACKED) {
    test(`TC-ack-once-03 the ${kind} acknowledged by a step cut at ${where} is listed by the next next and no later one`, async () => {
      const event = world.service.addEvent(kind, fields);
      await cutNextAt(world.context, call);
      assert.equal(event.acked, true);
      const done = [...world.journal];

      const result = await nextWithFreshClient();

      assert.deepEqual(listedIn(result), lists(event));
      assert.deepEqual(result.failed, []);
      assert.deepEqual(world.acks(), ['POST /api/events/1/ack']);
      assert.deepEqual(world.journal, done);
      assert.equal(done.filter((line) => line === 'git pull').length, kind === 'merge' ? 1 : 0);
      assert.deepEqual(listedIn(await nextWithFreshClient()), {});
      assert.equal('carried' in world.state(), false);
    });
  }
}
