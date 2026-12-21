import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { classify } from '../../kit/manifest.mjs';
import { committedRepo } from '../config/support.mjs';
import { KIT_FOLDER, TEMP, git, install, lockOf, sampleProject } from '../release/support.mjs';
import { PROFILE_FILE } from './checker/tree.mjs';
import { tree } from './support.mjs';

const KIT_CLI = join(KIT_FOLDER, 'scripts', 'autopilot', 'kit', 'kit.mjs');
const TAG = 'v1-profile';

const tagged = () => {
  const root = join(mkdtempSync(join(TEMP, 'profile-source-')), 'source');
  committedRepo(root, {
    'autopilot-kit.json': JSON.stringify({ root: 'kit/', files: ['scripts/'] }),
    [PROFILE_FILE]: readFileSync(join(tree.root, PROFILE_FILE), 'utf8'),
    'kit/scripts/tool.mjs': '// the tool\n',
  });
  git(['tag', TAG], root);
  return pathToFileURL(root).href;
};

test('TC-kit-profile-06 classify of the real manifest and tree sorts the file as neither a kit file nor a seed', () => {
  assert.ok(existsSync(join(tree.root, PROFILE_FILE)));
  const entries = [...tree.kit.keys(), ...tree.seeds.keys()].map((path) => ({ path: `kit/${path}`, mode: '100644' }));

  const { kit, seeds } = classify(tree.manifest, [...entries, { path: PROFILE_FILE, mode: '100644' }, { path: `kit/${PROFILE_FILE}`, mode: '100644' }]);

  assert.equal(kit.has(PROFILE_FILE), false);
  assert.equal(seeds.has(PROFILE_FILE), false);
  assert.equal(kit.has(`kit/${PROFILE_FILE}`), false);
  assert.equal(kit.size, tree.kit.size);
  assert.equal(seeds.size, tree.seeds.size);
});

test('TC-kit-profile-06 install and update of a tagged source with the file at its root leave it out of the project and the lock', () => {
  const url = tagged();
  const project = sampleProject();

  const done = install(project, url, TAG);
  const locked = Object.keys(lockOf(project).files);
  const again = spawnSync(process.execPath, [KIT_CLI, 'update', '--from', url, '--ref', TAG, '--project', project], { encoding: 'utf8', windowsHide: true });

  assert.equal(done.code, 0, done.stderr);
  assert.ok(existsSync(join(project, 'scripts', 'tool.mjs')));
  assert.equal(existsSync(join(project, PROFILE_FILE)), false);
  assert.deepEqual(locked, ['scripts/tool.mjs']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, new RegExp(`^already at ${TAG}$`, 'm'));
  assert.equal(existsSync(join(project, PROFILE_FILE)), false);
});
