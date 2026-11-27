import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runInteractiveSession } from '../../../relay/session/interactive.mjs';
import { leadReader } from '../../../relay/session/transcript.mjs';
import { idleClock } from '../idle/clock.mjs';
import { closing, relayHarness } from '../support.mjs';
import { MINUTE, SECOND, fakeWindowHost, lead, turnEnd, typed } from '../interactive/fake-window.mjs';

const ID = 'cccccccc-3333-4333-8333-333333333333';
const IDLE_MS = 120 * MINUTE;
const LINE = JSON.stringify(closing('batch_done', 4));
const SUMMARY = 'Four tasks went to the owner.';
const SILENCE = 'its transcripts did not change for 120 minutes and it was stopped';

let harness;

afterEach(() => harness.service.close());

function stateAfter(entries) {
  const file = join(mkdtempSync(join(tmpdir(), 'closing-')), 'session.jsonl');
  writeFileSync(file, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  return leadReader(file)();
}

async function windowWith(writes) {
  harness = await relayHarness({ sessions: [] });
  const clock = idleClock();
  const host = fakeWindowHost({ clock, projects: harness.projects, plans: [{ writes: [{ at: 0, entries: [typed('/autopilot start')] }, ...writes] }] });
  const running = runInteractiveSession({ root: harness.root, name: 'example-project relay 1 start cccccccc', host, clock, idleMs: IDLE_MS, env: {} }, ID, '/autopilot start');
  let outcome = null;
  running.then((value) => { outcome = value; });
  return { clock, window: () => host.opened[0], running, outcome: () => outcome };
}

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

const placements = {
  first: `${LINE}\n\n${SUMMARY}`,
  'in the middle': `Batch over.\n\n${LINE}\n\n${SUMMARY}`,
};

for (const [place, text] of Object.entries(placements)) {
  test(`TC-closing-line-anywhere-03 a Lead message with the closing line ${place} holds the closing, and turn_duration after it ends the session at that turn end`, async () => {
    const state = stateAfter([typed('go'), lead(text)]);
    assert.deepEqual(state.closing, closing('batch_done', 4));
    assert.equal(state.turnEnded, false);
    assert.equal(stateAfter([typed('go'), lead(text), turnEnd()]).turnEnded, true);

    const { clock, window, running } = await windowWith([{ at: MINUTE, entries: [lead(text), turnEnd()] }]);
    clock.advance(MINUTE - 5 * SECOND);
    assert.equal(window().ends, 0);
    clock.advance(5 * SECOND);
    const session = await running;

    assert.equal(window().endedAt, MINUTE);
    assert.equal(session.cut, false);
    assert.deepEqual(session.closing, closing('batch_done', 4));
  });

  test(`TC-closing-line-anywhere-03 a Lead message with the closing line ${place} and no turn_duration ends the session 30 s after the relay saw it`, async () => {
    const { clock, window, running, outcome } = await windowWith([{ at: MINUTE, entries: [lead(text)] }]);

    clock.advance(MINUTE + 29 * SECOND);
    await settle();
    assert.equal(window().ends, 0);
    assert.equal(outcome(), null);
    clock.advance(SECOND);
    const session = await running;

    assert.equal(window().endedAt, MINUTE + 30 * SECOND);
    assert.equal(session.cut, false);
    assert.deepEqual(session.closing, closing('batch_done', 4));
  });
}

const notTheClosing = {
  'a user entry': [{ type: 'user', message: { role: 'user', content: `${LINE}\n${SUMMARY}` }, promptSource: 'queued' }],
  'an isSidechain entry': [lead(`${LINE}\n${SUMMARY}`, 'end_turn', { isSidechain: true })],
  'a Lead entry that ended with tool_use': [lead(`${LINE}\n${SUMMARY}`, 'tool_use')],
  'a sentence quoting the line': [lead(`The closing line \`${LINE}\` was not seen by the relay.`)],
};

for (const [name, entries] of Object.entries(notTheClosing)) {
  test(`TC-closing-line-anywhere-04 the closing line in ${name} leaves the closing null and the session open after 30 s`, async () => {
    assert.equal(stateAfter([typed('go'), ...entries]).closing, null);

    const { clock, window, outcome } = await windowWith([{ at: MINUTE, entries }]);
    clock.advance(MINUTE + 31 * SECOND);
    await settle();

    assert.equal(window().ends, 0);
    assert.equal(outcome(), null);
  });
}

test('TC-closing-line-anywhere-04 a closing line only in a file under subagents leaves the session open after 30 s', async () => {
  const { clock, window, running, outcome } = await windowWith([{ at: MINUTE, file: 'agent-a', entries: [lead(`${LINE}\n${SUMMARY}`), turnEnd()] }]);
  clock.advance(MINUTE + 31 * SECOND);
  await settle();

  assert.equal(window().ends, 0);
  assert.equal(outcome(), null);
  clock.advance(121 * MINUTE - clock.now());
  const session = await running;

  assert.equal(session.closing, null);
  assert.equal(session.why, SILENCE);
});

test('TC-closing-line-anywhere-04 a later Lead message with other text and no closing line forgets the closing, and a tool-only or empty one keeps it', () => {
  const seen = [typed('go'), lead(`${LINE}\n${SUMMARY}`)];
  const forgotten = stateAfter([...seen, lead('One more thing.', 'tool_use')]);
  assert.equal(forgotten.closing, null);
  assert.equal(forgotten.turnEnded, false);
  const toolOnly = { type: 'assistant', isSidechain: false, message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: {} }], stop_reason: 'tool_use' } };
  assert.deepEqual(stateAfter([...seen, toolOnly]).closing, closing('batch_done', 4));
  assert.deepEqual(stateAfter([...seen, lead('')]).closing, closing('batch_done', 4));
});
