import { ISSUE } from '../step/support.mjs';
import { HASHES, MAY_AGREE, SVC, SVC_FILE, pathsWorld, taskLine } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

test('TC-agreed-security-paths-01 a pull request that changes the security path agreed for 501 is approved without a card and merged by the session', async () => {
  world = await pathsWorld({ setting: MAY_AGREE, line: SVC, files: { [SVC_FILE]: 'a' } });
  const [record] = world.records();
  assert.equal(taskLine(record, ISSUE), `Task: 501 core/x-one ${HASHES.tasks[ISSUE]} kit/svc/`);

  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head: world.head });
  assert.deepEqual(world.cards(), []);
  assert.equal((await world.merge()).merged, true);
  assert.equal(world.puts().length, 1);
});
