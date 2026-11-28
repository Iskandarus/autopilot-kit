import { TEMP } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { withRoot } from '../parallel/machine-root/support.mjs';
import { closing, relayHarness } from './support.mjs';
import { MINUTE, closingText, drive, lead, turnEnd, typed } from './interactive/fake-window.mjs';
import { CASE_TIMEOUT_MS } from './wait/wait.mjs';

const MACHINE = join(TEMP, 'machine');
const ID = 'cccccccc-3333-4333-8333-333333333333';

let harness;

afterEach(() => harness.service.close());

const quiet = { isTTY: false, write: () => {} };

test('TC-machine-worktrees-root-06 a headless session the relay starts carries AUTOPILOT_WORKTREES_ROOT unchanged', { timeout: CASE_TIMEOUT_MS }, async () => {
  harness = await relayHarness({ sessions: [] });
  harness.plan([{ closing: closing('batch_done', 1), files: { [join(harness.stateDir, 'STOP')]: 'graceful' } }]);

  const code = await withRoot(MACHINE, () => harness.start({ out: quiet, window: harness.host, sessionClock: harness.sessionClock }));

  assert.equal(code, 0);
  assert.equal(harness.calls().length, 1);
  assert.equal(harness.calls()[0].env.AUTOPILOT_WORKTREES_ROOT, MACHINE);
});

test('TC-machine-worktrees-root-06 a window session the relay starts carries AUTOPILOT_WORKTREES_ROOT unchanged', { timeout: CASE_TIMEOUT_MS }, async () => {
  const stopped = {
    writes: [
      { at: 0, entries: [typed('the prompt'), lead('Working.', 'tool_use')] },
      { at: MINUTE, entries: [lead(closingText('stopped', 0)), turnEnd()] },
    ],
    onOpen: () => harness.service.addEvent('stop', { data: { mode: 'graceful' } }),
  };
  harness = await relayHarness({ ids: [ID], windows: [stopped] });

  const code = await withRoot(MACHINE, () => drive(harness.sessionClock, harness.start({ out: quiet })));

  assert.equal(code, 0);
  assert.equal(harness.host.opened.length, 1);
  assert.equal(harness.host.opened[0].env.AUTOPILOT_WORKTREES_ROOT, MACHINE);
});
