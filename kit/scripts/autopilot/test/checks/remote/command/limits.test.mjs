import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { cutOff, ended, probed, proofOf, restoreWorld } from './support.mjs';

afterEach(restoreWorld);

const LIMIT_LINE = 'autopilot-entrypoint: the limit of 1800 seconds was reached\n';
const check = { timeoutMinutes: 30 };

test('TC-own-cloud-script-03 the script is told the limit of the check and gets 10 minutes more', async () => {
  const { calls: [{ env, timeoutMs }] } = await probed({ check, answers: { run: () => ended(0) } });

  assert.deepEqual([env.AUTOPILOT_LIMIT_SECONDS, timeoutMs], ['1800', 2400000]);
});

for (const { name, run } of [
  { name: 'on stderr', run: (call) => ended(124, `${proofOf(call).start}12 items\n`, LIMIT_LINE) },
  { name: 'on stdout, with words of the script on stderr after it', run: (call) => ended(1, `${proofOf(call).start}${LIMIT_LINE}`, 'removing the machine\n') },
]) {
  test(`TC-own-cloud-script-03 a start and the limit line of the container last ${name} is a timeout`, async () => {
    const { json, log, left } = await probed({ check, answers: { run } });

    assert.deepEqual([json.result, json.exitCode, json.capacity], ['timedOut', null, 'command']);
    assert.match(log, /=> probe timed out after 30 min \(limit 30 min\)\n\n$/);
    assert.deepEqual(left, []);
  });
}

test('TC-own-cloud-script-03 a script the kit ended at its cap is a timeout with a start line in its output', async () => {
  const { json, log, calls } = await probed({ check, answers: { run: (call) => cutOff(`${proofOf(call).start}12 items\n`) } });

  assert.deepEqual([json.result, json.exitCode], ['timedOut', null]);
  assert.match(log, /\n12 items\n[\s\S]*=> probe timed out after 40 min \(limit 30 min\)\n\n$/);
  assert.deepEqual(calls.map(({ action }) => action), ['run', 'end']);
});

test('TC-own-cloud-script-03 a script the kit ended at its cap with no start line is refused', async () => {
  const { json } = await probed({ check, answers: { run: () => cutOff('renting\n') } });

  assert.deepEqual([json.result, json.reason], ['refused', 'the script was ended 40 min after its start and the check never started']);
});

test('a script the kit ended at its cap after the end of the check keeps the verdict of the check', async () => {
  const { json } = await probed({ check, answers: { run: (call) => cutOff(proofOf(call).start + proofOf(call).end(3)) } });

  assert.deepEqual([json.result, json.exitCode], ['fail', 3]);
});

for (const { name, output } of [
  { name: 'the line of another limit', output: 'autopilot-entrypoint: the limit of 60 seconds was reached\n' },
  { name: 'output after the limit line', output: `${LIMIT_LINE}12 passed\n` },
]) {
  test(`a start, no end and ${name} is no timeout`, async () => {
    const { json } = await probed({ check, answers: { run: (call) => ended(1, proofOf(call).start + output) } });

    assert.deepEqual([json.result, json.reason], ['refused', "the script ended with 1 before the check's end was seen"]);
  });
}
