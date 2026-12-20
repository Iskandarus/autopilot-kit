import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { handedByEvents, handedOverBy } from '../../../run/handoff/handed.mjs';
import { eventsPathOf } from '../../../run/journal.mjs';
import { closing } from '../../support/session/world.mjs';

let folder;

afterEach(async () => {
  if (folder) rmSync(folder, { recursive: true, force: true });
  folder = null;
});

const stamp = (event, issue, session, extra = {}) => JSON.stringify({ event, issue, ...(session ? { session } : {}), ...extra, ts: '2026-10-18T12:00:00Z' });

const COUNTS = [
  { name: '3 ready of an earlier session, 2 ask of a later one and 1 ready of this one', line: null, events: [['ready', 1, 'A'], ['ready', 2, 'A'], ['ready', 3, 'A'], ['ask', 4, 'Z'], ['ask', 5, 'Z'], ['ready', 6, 'ME']], expected: 1 },
  { name: 'a line of 2 and the same 2 issues in the events', line: 2, events: [['ready', 1, 'ME'], ['ask', 2, 'ME']], expected: 2 },
  { name: 'a line of 0 and 2 issues in the events', line: 0, events: [['ready', 1, 'ME'], ['ask', 2, 'ME']], expected: 2 },
  { name: 'a line of 3 and 1 issue in the events', line: 3, events: [['ready', 1, 'ME']], expected: 3 },
  { name: 'events with no session and no line', line: null, events: [['ready', 1, null], ['ask', 2, null]], expected: 0 },
  { name: 'the same issue ready twice in this session', line: null, events: [['ready', 7, 'ME'], ['ready', 7, 'ME']], expected: 1 },
];

for (const { name, line, events, expected } of COUNTS) {
  test(`TC-relay-idle-cut-04 ${name} count ${expected}`, () => {
    folder = mkdtempSync(join(tmpdir(), 'handed-'));
    const journal = join(folder, 'run.md');
    writeFileSync(eventsPathOf(journal), `${events.map(([event, issue, session]) => stamp(event, issue, session)).join('\n')}\n`);

    const handed = handedOverBy(journal, 'ME', line === null ? null : closing('batch_done', line));

    assert.equal(handed, expected);
  });
}

test('TC-no-task-ask-02 an ask of no task is not a task handed over, and a ready or an ask of a task is', () => {
  folder = mkdtempSync(join(tmpdir(), 'handed-'));
  const journal = join(folder, 'run.md');
  const lines = [stamp('ask', 90, 'S1', { noTask: true })];
  const expectHanded = (count) => {
    writeFileSync(eventsPathOf(journal), `${lines.join('\n')}\n`);
    assert.equal(handedByEvents(journal, 'S1'), count);
    assert.equal(handedOverBy(journal, 'S1', closing('batch_done', 0)), count);
  };

  expectHanded(0);
  lines.push(stamp('ready', 11, 'S1'));
  expectHanded(1);
  lines.push(stamp('ask', 12, 'S1'));
  expectHanded(2);
});

test('an events file that exists but cannot be read counts 0 and leaves the closing line to decide', () => {
  folder = mkdtempSync(join(tmpdir(), 'handed-'));
  const journal = join(folder, 'run.md');
  mkdirSync(eventsPathOf(journal));

  assert.equal(handedOverBy(journal, 'ME', null), 0);
  assert.equal(handedOverBy(journal, 'ME', closing('batch_done', 2)), 2);
});
