import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { runSession } from '../../../relay/session/run.mjs';
import { closing, relayHarness, until } from '../support.mjs';
import { idleClock } from './clock.mjs';

const DRIVER = join(import.meta.dirname, '..', '..', '..', 'relay-drivers', 'drive-claude.mjs');
const MINUTE = 60 * 1000;
const IDLE = 60 * MINUTE;
const RESULT = JSON.stringify({ type: 'result', result: JSON.stringify(closing('nothing_left', 0)) });

let harness;

afterEach(() => harness.service.close());

async function drivenSession() {
  harness = await relayHarness({ sessions: [] });
  const file = join(harness.root, 'drive.txt');
  writeFileSync(file, '');
  const clock = idleClock();
  const seen = [];
  let outcome = null;
  const running = runSession({ root: harness.root, claude: [process.execPath, DRIVER], idleMs: IDLE, clock, env: { FAKE_DRIVE_FILE: file }, onEvent: (entry) => seen.push(entry) }, 'S1', '/autopilot start').then((session) => { outcome = session; return session; });
  const write = (line) => appendFileSync(file, `${line}\n`);
  const stdoutLine = async (entry) => {
    const before = seen.length;
    write(JSON.stringify(entry));
    await until(() => seen.length > before, 'the session line');
  };
  return { clock, write, stdoutLine, running, outcome: () => outcome };
}

test('TC-finish-in-flight-04 a session that has run long but still writes is not cut', async () => {
  const { clock, write, stdoutLine, running } = await drivenSession();

  for (const minute of [0, 50, 100, 150]) {
    clock.advance(minute * MINUTE - clock.now());
    await stdoutLine({ type: 'assistant', minute });
  }
  write(RESULT);
  write('exit');
  const session = await running;

  assert.equal(clock.now(), 150 * MINUTE);
  assert.equal(session.cut, false);
  assert.equal(session.why, null);
  assert.equal(session.code, 0);
  assert.equal(clock.pending(), 0);
});

test('TC-finish-in-flight-05 a session whose last line is 60 minutes old is stopped at minute 80, not at 79', async () => {
  const { clock, stdoutLine, running, outcome } = await drivenSession();
  await stdoutLine({ type: 'assistant' });
  clock.advance(20 * MINUTE);
  await stdoutLine({ type: 'assistant' });

  clock.advance(59 * MINUTE);
  await new Promise((resolve) => { setTimeout(resolve, 200); });

  assert.equal(outcome(), null);
  assert.equal(clock.pending(), 1);

  clock.advance(MINUTE);
  const session = await running;

  assert.equal(session.cut, true);
  assert.match(session.why, /no output for 60 minutes/);
  assert.equal(clock.now(), 80 * MINUTE);
});

for (const type of ['assistant', 'tool_use', 'rate_limit_event', 'system']) {
  test(`TC-finish-in-flight-05 a ${type} line counts as a change of the stream`, async () => {
    const { clock, stdoutLine, running } = await drivenSession();
    clock.advance(20 * MINUTE);
    await stdoutLine({ type });

    clock.advance(59 * MINUTE);
    assert.equal(clock.pending(), 1);
    clock.advance(MINUTE);
    const session = await running;

    assert.equal(session.cut, true);
    assert.equal(clock.now(), 80 * MINUTE);
  });
}

test('TC-finish-in-flight-05 stderr alone does not count as a change of the stream', async () => {
  const { clock, write, stdoutLine, running } = await drivenSession();
  await stdoutLine({ type: 'assistant' });

  clock.advance(30 * MINUTE);
  write('err:working on it');
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  clock.advance(30 * MINUTE);
  const session = await running;

  assert.equal(session.cut, true);
  assert.equal(clock.now(), 60 * MINUTE);
});
