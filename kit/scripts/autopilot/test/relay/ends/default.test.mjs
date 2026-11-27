import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { optionsOf } from '../../../relay.mjs';
import { SETTINGS } from '../../../relay/session/run.mjs';
import { closing, relayHarness } from '../support.mjs';
import { drive } from '../interactive/fake-window.mjs';
import { IDS, stoppedAtOpen } from './support.mjs';
import { CASE_TIMEOUT_MS } from '../wait/wait.mjs';

const [FIRST] = IDS;

let harness = null;

afterEach(() => harness?.service.close());

const quiet = { out: { isTTY: false, write: () => {} } };

test('TC-relay-session-ends-05 with no flag the relay opens a window and starts no claude -p', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({ ids: IDS, windows: [stoppedAtOpen(() => harness)] });
  const options = optionsOf([]);
  assert.equal(options.interactive, true);

  assert.equal(await drive(harness.sessionClock, harness.start({ interactive: false, ...options, batch: 3, ...quiet })), 0);

  assert.equal(harness.host.opened.length, 1);
  assert.equal(harness.host.opened[0].command, 'claude');
  assert.equal(harness.host.opened[0].args.includes('-p'), false);
  assert.deepEqual(harness.calls(), []);
});

test('TC-relay-session-ends-05 with --headless the relay runs claude -p with the prompt on stdin and no wait ceiling, and opens no window', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({ ids: IDS, windows: [] });
  harness.plan([{ closing: closing('batch_done', 1), files: { [join(harness.stateDir, 'STOP')]: 'graceful' } }]);
  const options = optionsOf(['--headless']);
  assert.equal(options.interactive, false);

  assert.equal(await harness.start({ interactive: true, ...options, batch: 3, ...quiet }), 0);

  const [call, ...rest] = harness.calls();
  assert.deepEqual(rest, []);
  assert.deepEqual(call.args, ['-p', '--session-id', FIRST, '--output-format', 'stream-json', '--verbose', '--permission-mode', 'auto', '--settings', SETTINGS]);
  assert.equal(call.prompt, '/autopilot batch=3 start');
  assert.equal(call.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, '0');
  assert.equal(harness.host.opened.length, 0);
});

test('TC-relay-session-ends-05 --interactive is still accepted and changes nothing', () => {
  assert.equal(optionsOf(['--interactive']).interactive, true);
  assert.equal(optionsOf(['--interactive', '--headless']).interactive, false);
});
