import { assertCardAndRefusal, commitAll, gitIn, mergeWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const REASON = 'the local origin/main differs from the remote: fetch and call ready again';

/** A commit beside main whose configuration has autoMerge off, which only the remote is said to have. */
function mainWithSettingOff() {
  gitIn(world.root, 'switch', '-q', '-c', 'side');
  const config = JSON.parse(gitIn(world.root, 'show', 'HEAD:autopilot.config.json'));
  const commit = commitAll(world.root, { 'autopilot.config.json': JSON.stringify({ ...config, autoMerge: { enabled: false, maxChangedLines: 60 } }, null, 2) }, 'Turn merges by the session off');
  gitIn(world.root, 'switch', '-q', 'main');
  return commit;
}

const EXAMPLES = [
  { name: 'names another commit whose config is off', lsRemote: () => ({ stdout: `${mainWithSettingOff()}\trefs/heads/main\n` }) },
  { name: 'fails', lsRemote: () => ({ stdout: '', status: 128 }) },
];

for (const { name, lsRemote } of EXAMPLES) {
  test(`TC-merge-agreed-plan-04 with autoMerge on in the local origin/main and ls-remote that ${name}, ready posts the card and merge refuses with off`, async () => {
    world = await mergeWorld();
    world.github.lsRemote = lsRemote();

    assert.equal(await assertCardAndRefusal(world, { code: 'off', key: 'sessionMergeRemoteDiffers' }), REASON);
    assert.ok(world.github.lsRemoteCalls.length >= 2);
  });
}
