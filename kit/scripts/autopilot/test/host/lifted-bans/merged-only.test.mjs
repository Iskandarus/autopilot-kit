import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { SETTINGS, sessionArgs } from '../../../relay/session/run.mjs';
import { text } from '../../../service/texts.mjs';
import { project } from '../../newer-kit/support.mjs';
import { closing, relayHarness } from '../../relay/support.mjs';
import { builtPath, committedConfigs, realShow, withBans } from './support.mjs';

const FIRST = 'aaaaaaaa-1111-4111-8111-111111111111';
const LOCAL = withBans(['gh api']);

let harness = null;
let found = null;
let restore = null;

afterEach(async () => {
  delete process.env.AUTOPILOT_SANDBOX_URL;
  delete process.env.AUTOPILOT_SANDBOX_TOKEN;
  restore?.();
  await harness?.service.close();
  await found?.service.close();
  [harness, found, restore] = [null, null, null];
});

const committed = (root) => execFileSync('git', ['show', 'main:autopilot.config.json'], { cwd: root, encoding: 'utf8' });

for (const [name, origin] of [['origin/main has no field', withBans(undefined)], ['no origin/main at all', null]]) {
  test(`TC-user-lifts-a-ban-06 ${name}: "gh api" in the working file and on local main lifts nothing for a headless session`, async () => {
    harness = await relayHarness({ ids: [FIRST], sessions: [{ closing: closing('nothing_left', 0) }] });
    committedConfigs(harness.root, { origin, local: LOCAL });
    process.env.AUTOPILOT_SANDBOX_URL = harness.service.url;
    process.env.AUTOPILOT_SANDBOX_TOKEN = harness.service.token;
    assert.deepEqual(JSON.parse(committed(harness.root)).liftedBans, ['gh api']);
    restore = realShow();

    const finished = harness.start({ batch: 2 });
    await harness.pollOrEnd(finished);
    harness.service.addEvent('stop', { data: { mode: 'graceful' } });
    assert.equal(await finished, 0);

    const [args] = harness.calls().map((call) => call.args);
    assert.deepEqual(args, sessionArgs(FIRST));
    assert.equal(args[args.indexOf('--settings') + 1], SETTINGS);
    assert.equal(existsSync(builtPath(harness.stateDir)), false);
  });

  test(`TC-user-lifts-a-ban-06 ${name}: "gh api" in the working file and on local main adds nothing to the relay start notice`, async () => {
    found = await project({ lock: null, relay: '4242' });
    committedConfigs(found.root, { origin, local: LOCAL });
    restore = realShow();

    await found.start();

    assert.deepEqual(found.notices(), [text('startRelay')]);
  });
}

test('TC-user-lifts-a-ban-06 the same repository with "gh api" pushed to origin/main lifts it, so the read above is the merged one', async () => {
  found = await project({ lock: null, relay: '4242' });
  committedConfigs(found.root, { origin: LOCAL, local: LOCAL });
  restore = realShow();

  await found.start();

  assert.deepEqual(found.notices(), [`${text('startRelay')}\n${text('startBansLifted', { bans: 'gh api' })}`]);
});
