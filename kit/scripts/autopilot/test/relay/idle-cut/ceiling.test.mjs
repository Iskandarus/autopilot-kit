import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { closing, relayHarness, until } from '../support.mjs';

const CEILING = 'CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS';

let harness;
let inherited;

afterEach(async () => {
  if (inherited === undefined) delete process.env[CEILING];
  else process.env[CEILING] = inherited;
  await harness.service.close();
});

const examples = [
  { name: 'the relay environment has no such variable', value: undefined },
  { name: 'the relay environment has 600000', value: '600000' },
];

for (const { name, value } of examples) {
  test(`TC-relay-idle-cut-01 when ${name} a start, a continue and a recover session all see the ceiling at 0`, async () => {
    inherited = process.env[CEILING];
    if (value === undefined) delete process.env[CEILING];
    else process.env[CEILING] = value;
    harness = await relayHarness({
      ids: ['S1', 'S2', 'S3'],
      sessions: [{ closing: closing('batch_done', 1) }, { exit: 137 }, { closing: closing('nothing_left', 0) }],
    });
    const finished = harness.start({ batch: 2 });
    await until(() => harness.counter.polls === 1, 'the relay waiting');
    harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    assert.equal(await finished, 0);

    const calls = harness.calls();
    assert.deepEqual(calls.map((call) => call.prompt.split(' ').at(1)), ['batch=2', 'batch=2', 'recover']);
    for (const call of calls) {
      assert.equal(call.env[CEILING], '0');
      assert.equal(call.env.AUTOPILOT_RELAY, String(process.pid));
      assert.equal(call.env.AUTOPILOT_STALL_MINUTES, '30');
    }
  });
}
