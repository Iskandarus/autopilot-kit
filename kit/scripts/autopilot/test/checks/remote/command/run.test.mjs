import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { tempLeft } from '../support.mjs';
import { COMMAND, PLACE, exampleScript, probed, restoreWorld } from './support.mjs';

afterEach(restoreWorld);

test('TC-own-cloud-script-01 a check runs through the example script of the reference at its commit and passes on the proof of its end', async () => {
  const { root, code, json, log, calls, aws, commit, left } = await probed();

  assert.deepEqual([code, json.result, json.exitCode, json.capacity, json.commit, json.taskLeft], [0, 'pass', 0, 'command', commit, undefined], log);
  assert.match(log, /\nA\n=> probe passed\n\n$/);
  assert.ok(!log.includes('uncommitted') && !log.includes('autopilot-proof-'), log);
  assert.deepEqual(calls.map(({ action }) => action), ['run', 'end']);
  const [{ env, places, args }, end] = calls;
  assert.match(env.AUTOPILOT_PROOF_MARK, /^[0-9a-f]{32}$/);
  assert.ok(!log.includes(env.AUTOPILOT_PROOF_MARK), log);
  assert.match(env.AUTOPILOT_RUN_ID, /^autopilot-example-sandbox-[0-9a-f]{12}$/);
  assert.equal(end.env.AUTOPILOT_RUN_ID, env.AUTOPILOT_RUN_ID);
  assert.deepEqual(end.args, args);
  for (const { cwd } of calls) assert.equal(resolve(cwd), resolve(root));
  assert.deepEqual(places.map(({ resource, vcpu, cloudTask }) => [resource, vcpu, cloudTask]), [[PLACE, 8, env.AUTOPILOT_RUN_ID]]);
  assert.deepEqual([aws, left, tempLeft()], [[], [], []]);
  assert.equal(existsSync(join(tmpdir(), env.AUTOPILOT_RUN_ID)), false);
});

test('TC-own-cloud-script-01 the script gets the sizes, the image and the names of the variables of the container', async () => {
  const { calls: [{ env }], commit } = await probed({ remote: { ...COMMAND, image: 'example/checks:1' } });

  assert.deepEqual(
    [env.AUTOPILOT_CPU, env.AUTOPILOT_MEMORY, env.AUTOPILOT_IMAGE, env.AUTOPILOT_CHECK_FOLDER, env.AUTOPILOT_COMMIT],
    ['8192', '16384', 'example/checks:1', 'api', commit],
  );
  assert.deepEqual(env.AUTOPILOT_CONTAINER_VARIABLES.split(' ').sort(), ['AUTOPILOT_CHECK_FOLDER', 'AUTOPILOT_COMMIT', 'AUTOPILOT_LIMIT_SECONDS', 'AUTOPILOT_PROOF_MARK']);
});

for (const own of [0, 3, 9]) {
  test(`TC-own-cloud-script-01 a check that ends with 3 fails with 3 when the script itself ends with ${own}`, async () => {
    const { code, json, log } = await probed({ run: ['node', '-e', 'process.exitCode = 3'], script: exampleScript(`process.exitCode = ${own};\n`) });

    assert.deepEqual([code, json.result, json.exitCode, json.capacity], [1, 'fail', 3, 'command'], log);
    assert.match(log, /=> probe failed with 3\n\n$/);
  });
}

test('a check that passes is a pass when the script itself ends with another code', async () => {
  const { json, log, left } = await probed({ script: exampleScript("if (AUTOPILOT_ACTION === 'run') process.exitCode = 5;\n") });

  assert.deepEqual([json.result, json.exitCode, left], ['pass', 0, []], log);
});

test('a variable of the contract that an outer run left in the environment never reaches the script', async (t) => {
  const outer = { AUTOPILOT_IMAGE: 'outer/image:1', AUTOPILOT_OUTPUT_MARK: 'f'.repeat(32), AUTOPILOT_ARCHIVE_URL: 'https://outer.example/x' };
  Object.assign(process.env, outer);
  t.after(() => Object.keys(outer).forEach((name) => delete process.env[name]));

  const { calls: [{ env }] } = await probed({ read: Object.keys(outer) });

  for (const name of Object.keys(outer)) assert.equal(env[name], undefined);
});
