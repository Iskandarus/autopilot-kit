import { BRANCH, PR, commitAll, gitIn } from '../step/support.mjs';
import { russianFor } from '../../plan/chat/support.mjs';
import { HASHES, MAY_AGREE, SVC, SVC_FILE, pathsWorld, recordWith } from '../../plan/paths/support.mjs';
import { sandboxConfig } from '../../../config/support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { ConfigError, validConfig } from '../../../../config/load.mjs';
import { mergedOwnerPaths } from '../../../../owner/merge/setting.mjs';

const CONFIG = 'autopilot.config.json';
const AT_PLAN = 'Issue 501 names the owner path kit/svc/, which is or holds a path only the owner merges (the service: kit/svc/): take it out of its Owner paths line';
const KEPT = { group: 'the service', entry: 'kit/svc/' };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function assertRefusedAtPlan() {
  const given = russianFor({ ...HASHES, ownerPaths: { 501: [SVC] } });
  for (const way of ['--propose', '--agreed-in-chat']) assert.deepEqual(await world.withFile(way, given), { ok: false, reason: AT_PLAN }, way);
  assert.deepEqual(world.sent(), []);
  assert.deepEqual(world.records(), []);
}

for (const [name, setting] of [['absent', {}], ['false', { agreedSecurityPaths: false }]]) {
  test(`TC-agreed-security-paths-02 with the key ${name} a security path is refused at the plan, and merge refuses it though a record names it`, async () => {
    world = await pathsWorld({ agreed: false, setting, line: SVC, files: { [SVC_FILE]: 'a' } });
    await assertRefusedAtPlan();
    world.say(recordWith(` ${SVC}`, { shown: SVC }));

    assert.deepEqual(await world.merge(), { ok: false, code: 'ownerPath', reason: 'kit/svc/a.mjs is a path only the owner merges (the service: kit/svc/)' });
    assert.deepEqual(world.puts(), []);
  });
}

/** Turns the key on in the configuration of the branch, pushed to the pull request, and in the loaded one. */
function turnOnInBranch() {
  const { worktree, github } = world;
  const written = JSON.parse(readFileSync(join(worktree, CONFIG), 'utf8'));
  github.pulls[PR].head = commitAll(worktree, { [CONFIG]: JSON.stringify({ ...written, autoMerge: { ...written.autoMerge, ...MAY_AGREE } }) }, 'Turn it on');
  gitIn(worktree, 'push', '-q', 'origin', BRANCH);
  useConfig({ ...config(), autoMerge: { ...config().autoMerge, ...MAY_AGREE } });
}

test('TC-agreed-security-paths-02 with the key true only on the branch a security path is refused at the plan and at the merge', async () => {
  world = await pathsWorld({ agreed: false, line: SVC, files: { [SVC_FILE]: 'a' } });
  turnOnInBranch();
  await assertRefusedAtPlan();
  world.say(recordWith(` ${SVC}`, { shown: SVC }));

  assert.equal((await world.merge()).code, 'ownerPath');
  assert.deepEqual(world.puts(), []);
  for (const folder of [world.root, world.worktree]) assert.deepEqual(mergedOwnerPaths(folder, [SVC], [SVC])(SVC_FILE), KEPT, folder);
});

const autoMergeOf = (autoMerge) => validConfig({ ...sandboxConfig(), ...(autoMerge === undefined ? {} : { autoMerge }) }).autoMerge;

test('TC-agreed-security-paths-02 a configuration without the key loads the autoMerge of before, one with it the value written', () => {
  const written = { enabled: true, maxChangedLines: 60, ownerPaths: ['autopilot-kit.json'] };

  assert.deepEqual(autoMergeOf(undefined), { enabled: false, maxChangedLines: 800, ownerPaths: [] });
  assert.deepEqual(autoMergeOf(written), written);
  for (const agreedSecurityPaths of [true, false]) assert.deepEqual(autoMergeOf({ ...written, agreedSecurityPaths }), { ...written, agreedSecurityPaths });
});

test('TC-agreed-security-paths-02 the value "yes" is refused naming the key', () => {
  assert.throws(() => autoMergeOf({ agreedSecurityPaths: 'yes' }), (error) => error instanceof ConfigError && error.field === 'autoMerge.agreedSecurityPaths' && error.message.includes(error.field));
});
