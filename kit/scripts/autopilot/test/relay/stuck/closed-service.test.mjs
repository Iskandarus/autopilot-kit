import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { costState, endsRelay, exitsWith, lastPrompt } from '../ends/support.mjs';
import { drive } from '../interactive/fake-window.mjs';

const settled = () => new Promise((resolve) => { setTimeout(resolve, 500); });

test('TC-relay-test-drive-bound-03 a relay waiting for the owner makes no more requests once its test has closed the service', async () => {
  const { harness, start } = await endsRelay([exitsWith(129, [costState(), lastPrompt(), costState()])]);
  let running;
  try {
    running = drive(harness.sessionClock, start());
    await harness.pollOrEnd(running);

    await harness.service.close();
    await settled();
    const parkedAt = harness.counter.polls;
    await settled();
    assert.equal(harness.counter.polls, parkedAt, 'the relay went on polling a closed service');
  } finally {
    writeFileSync(join(harness.stateDir, 'STOP'), 'graceful');
    await harness.service.close();
  }
});
