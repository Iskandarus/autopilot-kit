import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { KIT_V1, KIT_V2, LOCK_FILE, PROJECT_FILES, SEEDS, SOURCE_ONLY, commitAll, hashes, kit, kitSource, lockOf, porcelain, read, sampleProject, snapshot } from './support.mjs';

const assertProjectFilesKept = (root) => {
  for (const [path, text] of Object.entries(PROJECT_FILES)) assert.equal(read(root, path), text, `${path} changed`);
};

test('TC-kit-install-update-01 install writes the kit and its lock, a second install changes nothing, and update to v2 makes exactly the kit changes', () => {
  const source = kitSource();
  const root = sampleProject();

  const install = kit(root, 'install', '--from', source.url, '--ref', 'v1');

  assert.equal(install.code, 0, install.stderr);
  for (const [path, text] of Object.entries(KIT_V1)) assert.equal(read(root, path), text, path);
  for (const path of Object.keys(SOURCE_ONLY)) assert.equal(existsSync(join(root, path)), false, `${path} was installed`);
  assert.equal(read(root, 'docs/workflow/test-cases.md'), SEEDS['docs/workflow/test-cases.md']);
  assert.deepEqual(lockOf(root), { source: source.url, tag: 'v1', commit: source.commits.v1, files: hashes(KIT_V1) });
  assertProjectFilesKept(root);

  commitAll(root, 'install the kit at v1');
  const installed = snapshot(root);
  const again = kit(root, 'install', '--from', source.url, '--ref', 'v1');

  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /already at v1/);
  assert.deepEqual(porcelain(root), []);
  assert.deepEqual(snapshot(root), installed);

  const update = kit(root, 'update', '--ref', 'v2');

  assert.equal(update.code, 0, update.stderr);
  assert.deepEqual(porcelain(root), [` D scripts/autopilot/dropped/old.mjs`, ` M ${LOCK_FILE}`, ' M scripts/autopilot/gates.mjs', '?? scripts/autopilot/run/next.mjs']);
  for (const [path, text] of Object.entries(KIT_V2)) assert.equal(read(root, path), text, path);
  assert.equal(existsSync(join(root, 'scripts/autopilot/dropped')), false);
  assert.deepEqual(lockOf(root), { source: source.url, tag: 'v2', commit: source.commits.v2, files: hashes(KIT_V2) });
  assertProjectFilesKept(root);
  assert.equal(read(root, 'docs/workflow/test-cases.md'), SEEDS['docs/workflow/test-cases.md']);

  commitAll(root, 'update the kit to v2');
  const updated = snapshot(root);
  const updateAgain = kit(root, 'update', '--ref', 'v2');

  assert.equal(updateAgain.code, 0, updateAgain.stderr);
  assert.match(updateAgain.stdout, /already at v2/);
  assert.deepEqual(porcelain(root), []);
  assert.deepEqual(snapshot(root), updated);
});
