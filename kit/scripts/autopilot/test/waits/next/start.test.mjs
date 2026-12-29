import { LINK, otherReads, OUTSIDER, project, SOON, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('TC-outside-waits-freed-06 start lists no Blocked card whose body names what it waits for outside, and asks no other repository', async () => {
  const { github, start } = await project({
    issues: {
      601: waiting([`Blocked by: ${LINK}`]),
      602: waiting([`- Blocked until: ${SOON}`]),
      603: waiting([]),
      604: waiting([`Blocked by: ${LINK}`], OUTSIDER),
      605: waiting([`Was blocked by: ${LINK}`, `Was blocked until: ${SOON}`]),
    },
  });

  const { blockedWithoutBlocker, blockedNotRead } = await start();

  assert.deepEqual(blockedWithoutBlocker.map(({ number }) => number), [603, 604, 605]);
  assert.equal(blockedNotRead, undefined);
  assert.deepEqual(otherReads(github), []);
});
