import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { handedByEvents, handedOverBy } from '../../../run/handoff/handed.mjs';
import { eventsPathOf } from '../../../run/journal.mjs';
import { stopped } from '../../support/notices.mjs';
import { closing, relayHarness } from '../../relay/support.mjs';

const NOTHING = 'three sessions in a row handed nothing to the owner';
const CUT_BY_CLAUDE = { closing: null, terminalReason: 'completed' };

let harness;
let folder;

afterEach(async () => {
  if (folder) rmSync(folder, { recursive: true, force: true });
  folder = null;
  await harness?.service.close();
  harness = null;
});

const stamp = (event, issue, session, extra = {}) => JSON.stringify({ event, issue, ...(session ? { session } : {}), ...extra, ts: '2026-10-18T12:00:00Z' });

function eventsFor(harnessed, session, lines) {
  return { [eventsPathOf(harnessed.journal)]: `${lines.map(([event, issue]) => stamp(event, issue, session)).join('\n')}\n` };
}

const handingSession = (session, lines) => ({ ...CUT_BY_CLAUDE, files: eventsFor(harness, session, lines) });

test('TC-relay-idle-cut-03 a session ended by claude -p that handed three issues over counts 3 and resets the empty count', async () => {
  const ids = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'];
  harness = await relayHarness({ ids, sessions: [] });
  harness.plan([
    { closing: closing('batch_done', 0) },
    { closing: closing('batch_done', 0) },
    handingSession('S3', [['ready', 11], ['ready', 12], ['ask', 13]]),
    { closing: closing('batch_done', 0) },
    { closing: closing('batch_done', 0) },
    { closing: closing('batch_done', 0) },
  ]);
  const entries = [];
  const code = await harness.start({ batch: 2, log: (entry) => { entries.push(entry); } });

  const sessions = entries.filter((entry) => entry.event === 'session');
  assert.equal(code, 0);
  assert.deepEqual(sessions.map((entry) => entry.handedOver), [0, 0, 3, 0, 0, 0]);
  assert.equal(sessions[2].closing, null);
  assert.match(harness.calls()[3].prompt, /^\/autopilot recover batch=2 /);
  assert.equal(harness.calls().length, 6);
  assert.deepEqual(harness.service.state.notices.map(({ text }) => text), [stopped(NOTHING)]);
});

test('TC-relay-idle-cut-06 three sessions in a row ended by claude -p with no events of their own stop the relay with one notice', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2', 'S3', 'S4'], sessions: [CUT_BY_CLAUDE, CUT_BY_CLAUDE, CUT_BY_CLAUDE, CUT_BY_CLAUDE] });
  writeFileSync(eventsPathOf(harness.journal), `${stamp('ready', 21, 'S0')}\n${stamp('ask', 22)}\n`);
  const code = await harness.start({ batch: 2 });

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 3);
  assert.deepEqual(harness.service.state.notices.map(({ text }) => text), [stopped(NOTHING)]);
});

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

test('TC-no-task-ask-03 three sessions that only asked a question of no task stop the relay as ones that handed nothing over', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2', 'S3'], sessions: [] });
  const asked = (session) => ({ [eventsPathOf(harness.journal)]: `${stamp('ask', 90, session, { noTask: true })}\n` });
  harness.plan([
    { closing: closing('batch_done', 0), files: asked('S1') },
    { closing: closing('batch_done', 0), files: asked('S2') },
    { closing: closing('batch_done', 0), files: asked('S3') },
  ]);
  const code = await harness.start({ batch: 2 });

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 3);
  assert.deepEqual(harness.service.state.notices.map(({ text }) => text), [stopped(NOTHING)]);
});

test('an events file that exists but cannot be read counts 0 and leaves the closing line to decide', () => {
  folder = mkdtempSync(join(tmpdir(), 'handed-'));
  const journal = join(folder, 'run.md');
  mkdirSync(eventsPathOf(journal));

  assert.equal(handedOverBy(journal, 'ME', null), 0);
  assert.equal(handedOverBy(journal, 'ME', closing('batch_done', 2)), 2);
});
