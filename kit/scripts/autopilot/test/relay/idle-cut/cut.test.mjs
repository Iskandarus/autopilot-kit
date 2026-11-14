import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runSession } from '../../../relay/session/run.mjs';
import { idleClock } from '../idle/clock.mjs';
import { closing, relayHarness, until } from '../support.mjs';

const DRIVER = join(import.meta.dirname, '..', '..', '..', 'relay-drivers', 'drive-claude.mjs');
const MINUTE = 60 * 1000;
const STOPPING = 'Background tasks still running 10m after the last turn (agent-a); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.\n';

const SILENCE = 'it wrote no output for 60 minutes and was stopped';

let harness;

afterEach(() => harness.service.close());

const logged = (entries) => (entry) => { entries.push(entry); };

async function whySilenceCut() {
  harness = await relayHarness({ sessions: [] });
  const quiet = harness;
  const file = join(quiet.root, 'drive.txt');
  writeFileSync(file, '');
  const clock = idleClock();
  const running = runSession({ root: quiet.root, claude: [process.execPath, DRIVER], idleMs: 60 * MINUTE, clock, env: { FAKE_DRIVE_FILE: file } }, 'S3', '/autopilot start');
  clock.advance(60 * MINUTE);
  const session = await running;
  return session.why;
}

test('TC-relay-idle-cut-05 the three ways to end without a closing line are cut with three different texts, and the next recover prompt carries the claude -p one', async () => {
  harness = await relayHarness({
    ids: ['S1', 'S2', 'S4'],
    sessions: [
      { closing: null, terminalReason: 'completed', stderr: `${STOPPING}another line\n` },
      { exit: 1 },
      { closing: closing('nothing_left', 1) },
    ],
  });
  const entries = [];
  const finished = harness.start({ batch: 2, log: logged(entries) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  const [byClaude, byExit] = entries.filter((entry) => entry.event === 'session');
  assert.equal(byClaude.cut.startsWith('it ended without the closing line: claude -p ended the session (terminal_reason completed)'), true, byClaude.cut);
  assert.match(byClaude.cut, /claude -p stopped the background tasks still running after 10m: agent-a/);
  assert.match(byExit.cut, /^it exited with code 1 and no closing line/);
  assert.equal(new Set([byClaude.cut, byExit.cut, SILENCE]).size, 3);
  const [, , recovery] = harness.calls();
  assert.match(recovery.prompt, /The last session was cut: it exited with code 1 and no closing line/);
});

test('TC-relay-idle-cut-05 the recover prompt after a session ended by claude -p carries its text', async () => {
  harness = await relayHarness({
    ids: ['S1', 'S2'],
    sessions: [{ closing: null, terminalReason: 'completed', stderr: `${STOPPING}another line\n` }, { closing: closing('nothing_left', 0) }],
  });
  const finished = harness.start({ batch: 2 });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  assert.equal(await finished, 0);

  const [, recovery] = harness.calls();
  assert.match(recovery.prompt, /The last session was cut: it ended without the closing line: claude -p ended the session \(terminal_reason completed\); claude -p stopped the background tasks still running after 10m: agent-a/);
});

test('TC-relay-idle-cut-05 without the stderr line the text still names claude -p and the terminal_reason', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [{ closing: null, terminalReason: 'completed' }, { closing: closing('nothing_left', 0) }] });
  const entries = [];
  const finished = harness.start({ batch: 2, log: logged(entries) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  const [session] = entries.filter((entry) => entry.event === 'session');
  assert.equal(session.cut, 'it ended without the closing line: claude -p ended the session (terminal_reason completed)');
});

test('TC-relay-idle-cut-05 a session silent past the session timeout is cut with the text of the stop by silence', async () => {
  assert.equal(await whySilenceCut(), SILENCE);
});

test('TC-relay-idle-cut-05 a session whose result is an error keeps the plain text, not the claude -p one', async () => {
  harness = await relayHarness({ ids: ['S1', 'S2'], sessions: [{ apiErrorStatus: 500, terminalReason: 'completed' }, { closing: closing('nothing_left', 0) }] });
  const entries = [];
  const finished = harness.start({ batch: 2, log: logged(entries) });
  await until(() => harness.counter.polls === 1, 'the relay waiting');
  harness.service.addEvent('stop', { data: { mode: 'graceful' } });
  await finished;

  const [session] = entries.filter((entry) => entry.event === 'session');
  assert.equal(session.cut, 'it ended without the closing line');
});
