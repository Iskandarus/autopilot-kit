import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { project } from '../../newer-kit/support.mjs';
import { committedConfigs, realShow, withBans } from './support.mjs';

const LOCAL = withBans(['gh api']);

let found = null;
let restore = null;

afterEach(async () => {
  delete process.env.AUTOPILOT_SANDBOX_URL;
  delete process.env.AUTOPILOT_SANDBOX_TOKEN;
  restore?.();
  await found?.service.close();
  [found, restore] = [null, null];
});

for (const [name, origin] of [['origin/main has no field', withBans(undefined)], ['no origin/main at all', null]]) {
  test(`TC-user-lifts-a-ban-06 ${name}: "gh api" in the working file and on local main adds nothing to the notice of a start under a host`, async () => {
    found = await project({ lock: null, host: '4242' });
    committedConfigs(found.root, { origin, local: LOCAL });
    restore = realShow();

    await found.start();

    assert.deepEqual(found.notices(), [text('startHost')]);
  });
}

test('TC-user-lifts-a-ban-06 the same repository with "gh api" pushed to origin/main lifts it, so the read above is the merged one', async () => {
  found = await project({ lock: null, host: '4242' });
  committedConfigs(found.root, { origin: LOCAL, local: LOCAL });
  restore = realShow();

  await found.start();

  assert.deepEqual(found.notices(), [`${text('startHost')}\n${text('startBansLifted', { bans: 'gh api' })}`]);
});
