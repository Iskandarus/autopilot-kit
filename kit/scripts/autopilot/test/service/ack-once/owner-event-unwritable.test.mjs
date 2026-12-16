import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { CLOSING, ISSUE, MERGED, PARTIAL, ownerWorld } from './support.mjs';

const SEND_BACK = { kind: 'send_back', fields: { issue: ISSUE, pr: PARTIAL, data: { text: 'Rename the button.' } } };
const MERGE = { kind: 'merge', fields: { issue: ISSUE, pr: CLOSING, data: MERGED } };
const worlds = [];

afterEach(async () => {
  while (worlds.length > 0) await worlds.pop().service.close();
});

async function press({ kind, fields }, { journal = true, unwritable = false, times = 1 } = {}, t) {
  const world = await ownerWorld();
  worlds.push(world);
  const opened = journal ? startJournal(world.context.root) : null;
  if (unwritable) mkdirSync(eventsPathOf(opened));
  await world.beginTask();
  world.service.addEvent(kind, fields);
  const warn = t.mock.method(console, 'warn', () => {});
  const answers = [];
  for (let step = 0; step < times; step += 1) answers.push(await steps.next(world.context));
  warn.mock.restore();
  const written = (name) => (opened && !unwritable ? readEvents(eventsPathOf(opened)).events.filter(({ event }) => event === name) : []);
  return { world, answers, answer: answers[0], warnings: warn.mock.calls.map((call) => call.arguments[0]), written, opened };
}

test('TC-event-log-write-never-fails-press-01 a send back whose event cannot be written is carried out, acknowledged and listed with one warning', async (t) => {
  const { world, answer, warnings } = await press(SEND_BACK, { unwritable: true }, t);

  assert.deepEqual(answer.sentBack, [{ issue: ISSUE, pr: PARTIAL }]);
  assert.deepEqual(answer.failed, []);
  assert.equal(world.acks().length, 1);
  assert.ok(world.github.issues[ISSUE].labels.includes('reopened'));
  assert.equal(world.card()[0], 'Todo');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^The sent_back event of issue 7012 was not written: .*EISDIR.* The send back is acknowledged all the same; the figures of the run miss it\.$/s);
});

test('TC-event-log-write-never-fails-press-02 a send back with a writable log gives the same answer and one sent_back line', async (t) => {
  const failing = await press(SEND_BACK, { unwritable: true }, t);
  const working = await press(SEND_BACK, {}, t);

  assert.deepEqual(working.answer.sentBack, failing.answer.sentBack);
  assert.equal(working.written('sent_back').length, 1);
  assert.equal(working.written('sent_back')[0].issue, ISSUE);
  assert.deepEqual(working.warnings, []);
});

test('TC-event-log-write-never-fails-press-03 a merge whose event cannot be written is carried out, acknowledged and listed with one warning', async (t) => {
  const { world, answer, warnings } = await press(MERGE, { unwritable: true }, t);

  assert.equal(answer.merged.length, 1);
  assert.equal(answer.merged[0].pr, CLOSING);
  assert.equal(answer.merged[0].issue, ISSUE);
  assert.equal(answer.merged[0].sha, 'abc1234');
  assert.deepEqual(answer.failed, []);
  assert.equal(world.acks().length, 1);
  assert.equal(world.card()[0], 'Done');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^The merged event of issue 7012 \(PR 7205\) was not written: .*EISDIR.* The merge is acknowledged all the same; the figures of the run miss it\.$/s);
});

test('TC-event-log-write-never-fails-press-04 a merge with a writable log gives the same answer and one merged line', async (t) => {
  const failing = await press(MERGE, { unwritable: true }, t);
  const working = await press(MERGE, {}, t);

  assert.deepEqual(working.answer.merged, failing.answer.merged);
  assert.deepEqual(working.written('merged').map(({ issue, pr }) => ({ issue, pr })), [{ issue: ISSUE, pr: CLOSING }]);
  assert.deepEqual(working.warnings, []);
});

test('TC-event-log-write-never-fails-press-05 a merge that leaves the issue open is carried out and acknowledged with one warning', async (t) => {
  const { world, answer, warnings } = await press({ kind: 'merge', fields: { issue: ISSUE, pr: PARTIAL, data: MERGED } }, { unwritable: true }, t);

  assert.deepEqual(answer.merged, [{ pr: PARTIAL, issue: ISSUE, sha: 'abc1234', pulled: true, stillOpen: true, status: 'todo' }]);
  assert.equal(world.acks().length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^The merged event of issue 7012 \(PR 7206\) was not written/);
});

test('TC-event-log-write-never-fails-press-06 an acknowledged merge is not offered again while the log stays unwritable', async (t) => {
  const { world, answers, warnings } = await press(MERGE, { unwritable: true, times: 2 }, t);

  assert.equal(answers[1].merged.length, 0);
  assert.deepEqual(answers[1].failed, []);
  assert.equal('notReached' in answers[1], false);
  assert.equal(warnings.length, 1);
  assert.equal(world.acks().length, 1);
});

test('TC-event-log-write-never-fails-press-07 a failed acknowledgement repeats the report and neither the work nor the warning', async (t) => {
  const world = await ownerWorld();
  worlds.push(world);
  mkdirSync(eventsPathOf(startJournal(world.context.root)));
  await world.beginTask();
  world.service.state.failingAcks = 1;
  world.service.addEvent(SEND_BACK.kind, SEND_BACK.fields);
  const warn = t.mock.method(console, 'warn', () => {});

  const first = await steps.next(world.context);
  const second = await steps.next(world.context);

  assert.equal(first.failed.length, 1);
  assert.equal(first.failed[0].carriedOut, true);
  assert.deepEqual(second.sentBack, [{ issue: ISSUE, pr: PARTIAL, again: true }]);
  assert.equal(warn.mock.calls.length, 1);
});

for (const { kind, fields } of [SEND_BACK, MERGE, { kind: 'skip', fields: { issue: ISSUE, pr: CLOSING } }]) {
  test(`TC-event-log-write-never-fails-press-08 a ${kind} with no run journal open is acknowledged and prints nothing`, async (t) => {
    const log = t.mock.method(console, 'log', () => {});
    const { world, answer, warnings } = await press({ kind, fields }, { journal: false }, t);

    assert.deepEqual(answer.failed, []);
    assert.equal(world.acks().length, 1);
    assert.deepEqual(warnings, []);
    assert.equal(log.mock.calls.length, 0);
  });
}

test('TC-event-log-write-never-fails-press-09 a merge with no issue named is acknowledged and the warning names the issue found', async (t) => {
  const { world, answer, warnings } = await press({ kind: 'merge', fields: { pr: CLOSING, data: MERGED } }, { unwritable: true }, t);

  assert.deepEqual(answer.failed, []);
  assert.equal(answer.merged[0].issue, ISSUE);
  assert.equal(world.acks().length, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^The merged event of issue 7012 \(PR 7205\) was not written/);
});
