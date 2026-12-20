import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOneAsync } from '../../checks/run.mjs';
import { PLACE_VARIABLE, runQueued } from '../../resources/run.mjs';
import { check, fixedNow, tempFolder } from '../heavy/history/support.mjs';
import { fakeChild } from '../heavy/run/support.mjs';
import { request, setup } from '../resources/support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

/** The environment a check `fields` add to is started with in `place`, undefined when it is that of the gate. */
async function envOf(place, fields = {}) {
  let given;
  const runner = async (command, args, { env }) => {
    given = env;
    return { ok: true, status: 0, stdout: '', stderr: '', durationMs: 1 };
  };
  await runOneAsync({ ...check('probe', 15), ...fields }, join(folder, 'key.log'), { runner, now: fixedNow(), place });
  return given;
}

test('a check a gate runs in a place knows the key of it, with a temp folder of its own or without', async () => {
  const place = { resource: 'cpu', key: 'cpu|gate|1' };
  for (const ownTemp of [false, true]) assert.equal((await envOf(place, { ownTemp }))[PLACE_VARIABLE], place.key);
  assert.deepEqual(await envOf(place), { ...process.env, [PLACE_VARIABLE]: place.key });
  assert.equal(await envOf(null), undefined);
});

test('a command run on a device gets the key of its place, or keeps the one of the cpu place it runs in', async () => {
  for (const [env, keeps] of [[{ PATH: 'p' }, false], [{ PATH: 'p', [PLACE_VARIABLE]: 'cpu|outer|1' }, true]]) {
    const { queue } = setup();
    const fake = fakeChild();
    let seen = null;
    const launch = (command, args, options) => {
      seen = { key: options.env[PLACE_VARIABLE], own: queue.list()[0].key };
      setImmediate(() => fake.child.emit('exit', 0));
      return fake.child;
    };
    await runQueued({ place: request('A', { resource: 'emulator-5554' }), command: 'node', env, stdio: 'ignore' }, { queue, launch, endTree: fake.endTree, err: () => {} });
    assert.equal(seen.key, keeps ? 'cpu|outer|1' : seen.own);
  }
});
