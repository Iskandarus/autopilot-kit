import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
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

const HOLDING = `
import { spawn } from 'node:child_process';
if (process.env.AUTOPILOT_ACTION === 'run') {
  process.stdout.write(\`autopilot-proof-\${process.env.AUTOPILOT_PROOF_MARK}:start\\n\`);
  process.stderr.write('${LIMIT_LINE.trim()}\\n');
  spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: ['ignore', 'ignore', 'inherit'], detached: process.platform === 'win32', windowsHide: true }).unref();
  process.exitCode = 1;
}
`;

test('TC-own-cloud-script-03 the limit line is the last one of a script whose child holds the output, whatever the supervisor says after it', async () => {
  const { json, log } = await probed({ check, script: HOLDING });

  assert.match(log, /the output was still held open after the check exited[^\n]*\n[^\n]*the tree of [^\n]*, which held the output open, was ended\n/);
  assert.deepEqual([json.result, json.exitCode], ['timedOut', null], log);
});

const SUPERVISOR = fileURLToPath(new URL('../../../../process-tree/supervise.mjs', import.meta.url));

/** What the supervisor keeps of a script that prints its start, more than it keeps and `last`, and ends with 1. */
function floodOf({ env }, last) {
  const program = `process.stdout.write('autopilot-proof-' + process.env.AUTOPILOT_PROOF_MARK + ':start\\n' + 'x'.repeat(5000) + '\\n' + ${JSON.stringify(last)}); process.exitCode = 1;`;
  const request = { command: 'node', args: ['-e', program], settleMs: 2000, keepBytes: 1000 };
  const answer = JSON.parse(spawnSync(process.execPath, [SUPERVISOR, JSON.stringify(request)], { env, encoding: 'utf8', windowsHide: true }).stdout);
  assert.match(answer.stdout, /^\[the first \d+ bytes of stdout were cut/);
  return { ok: false, ...answer };
}

for (const { name, run } of [
  { name: 'ended by the kit at its cap', run: (call) => ({ ...floodOf(call, '12 items\n'), status: null, timedOut: true }) },
  { name: 'with the limit line last', run: (call) => floodOf(call, LIMIT_LINE) },
]) {
  test(`TC-own-cloud-script-03 a script ${name} whose output lost its head is a timeout`, async () => {
    const { json } = await probed({ check, answers: { run } });

    assert.deepEqual([json.result, json.exitCode, json.reason], ['timedOut', null, undefined]);
  });
}

for (const { name, last, reason } of [
  { name: 'ends by itself', last: '12 passed\n', reason: "the script ended with 1 before the check's end was seen" },
  { name: 'ends with the line of the entrypoint', last: 'autopilot-entrypoint: the step "npm" before the check ended with 2\n', reason: 'autopilot-entrypoint: the step "npm" before the check ended with 2' },
]) {
  test(`TC-own-cloud-script-03 a script whose output lost its head and that ${name} gives no verdict`, async () => {
    const { json } = await probed({ check, answers: { run: (call) => floodOf(call, last) } });

    assert.deepEqual([json.result, json.exitCode, json.reason], ['refused', null, reason]);
  });
}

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
