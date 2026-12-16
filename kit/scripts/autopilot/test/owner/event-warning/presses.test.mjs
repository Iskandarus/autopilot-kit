import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { CLOSING, ISSUE, MERGED, PARTIAL, ownerWorld } from '../../service/ack-once/support.mjs';

const HELD = 'EBUSY: the file is held by another process';
const ALL_SAME = 'the figures of the run miss it.';
const worlds = [];

afterEach(async () => {
  while (worlds.length > 0) await worlds.pop().service.close();
});

const PRESSES = [
  { name: 'skip', kind: 'skip', fields: { issue: ISSUE, pr: CLOSING }, list: 'skipped', text: `The skipped event of PR ${CLOSING} was not written: ${HELD}. The skip is acknowledged all the same; ${ALL_SAME}` },
  { name: 'send back', kind: 'send_back', fields: { issue: ISSUE, pr: PARTIAL, data: { text: 'Rename the button.' } }, list: 'sentBack', text: `The sent_back event of issue ${ISSUE} was not written: ${HELD}. The send back is acknowledged all the same; ${ALL_SAME}` },
  { name: 'merge', kind: 'merge', fields: { issue: ISSUE, pr: CLOSING, data: MERGED }, list: 'merged', text: `The merged event of issue ${ISSUE} (PR ${CLOSING}) was not written: ${HELD}. The merge is acknowledged all the same; ${ALL_SAME}` },
  { name: 'answer', kind: 'answer', fields: { issue: ISSUE, data: { kind: 'text', text: 'Keep the old name.' } }, list: 'answered', text: `The answered event of issue ${ISSUE} was not written: ${HELD}. The answer is acknowledged all the same; ${ALL_SAME}`, asked: true },
];

for (const { name, kind, fields, list, text, asked } of PRESSES) {
  test(`TC-one-event-log-guard-05 the ${name} press answers as with a writable log and warns once with its text`, async (t) => {
    const world = await ownerWorld();
    worlds.push(world);
    startJournal(world.context.root);
    if (asked) assert.equal((await steps.ask(world.context, [String(ISSUE), 'Which name?', 'Rename (recommended)', 'Keep the name'])).ok, true);
    await world.beginTask();
    world.service.addEvent(kind, fields);
    const warn = t.mock.method(console, 'warn', () => {});
    replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
      if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
      return original(path, ...rest);
    });

    const answer = await steps.next(world.context);

    assert.equal(answer[list].length, 1);
    assert.deepEqual(answer.failed, []);
    assert.equal(world.acks().length, 1);
    assert.deepEqual(warn.mock.calls.map((call) => call.arguments[0]), [text]);
  });
}
