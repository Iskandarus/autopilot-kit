import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { project } from '../../newer-kit/support.mjs';
import { mergedOnOrigin, withBans } from '../../host/lifted-bans/support.mjs';

const opened = [];
const restores = [];

afterEach(async () => {
  restores.splice(0).reverse().forEach((restore) => restore());
  await Promise.all(opened.splice(0).map(({ service }) => service.close()));
});

async function started({ host, merged }) {
  const found = await project({ lock: null, host });
  opened.push(found);
  restores.push(mergedOnOrigin(merged));
  await found.start();
  return { notices: found.notices() };
}

test('TC-user-lifts-a-ban-04 with "gh api" merged the start under a host names the lifted ban on the line after its own', async () => {
  const { notices } = await started({ host: '4242', merged: withBans(['gh api']) });

  assert.deepEqual(notices, [`${text('startHost')}\n${text('startBansLifted', { bans: 'gh api' })}`]);
});

test('TC-user-lifts-a-ban-04 with "gh api" merged the editor chat start sends its own line alone', async () => {
  const { notices } = await started({ host: null, merged: withBans(['gh api']) });

  assert.deepEqual(notices, [text('startEditor')]);
});

for (const [name, merged] of [['without the field', withBans(undefined)], ['with []', withBans([])]]) {
  test(`TC-user-lifts-a-ban-04 ${name} the start under a host sends its own line alone`, async () => {
    const { notices } = await started({ host: '4242', merged });

    assert.deepEqual(notices, [text('startHost')]);
  });
}
