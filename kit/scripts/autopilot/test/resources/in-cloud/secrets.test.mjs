import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeAws, git, restoreRunner, untar } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { gitState, runCloud, tempLeft, world } from './support.mjs';

afterEach(() => restoreRunner());

const SECRET_FILES = ['.env', 'app/dart_defines.json'];
const SECRETS = { '.env': 'TOKEN=not-for-the-cloud', 'app/dart_defines.json': '{"KEY":"not-for-the-cloud"}' };

/** The repository of the cases with `secretFiles` naming both secret files and git's letter case rules of Linux. */
function secretWorld() {
  const folders = world({ project: { secretFiles: SECRET_FILES } });
  git(folders.root, 'config', 'core.ignorecase', 'false');
  return folders;
}

/** The paths of the upload that name a file of `secretFiles` in any letter case. */
const secretsIn = (files) => [...files.keys()].filter((path) => SECRET_FILES.includes(path.toLowerCase()));

async function uploadOf(root, api) {
  const before = gitState(root);
  const clock = fakeClock();
  const fake = fakeAws({ clock });

  const { code, stderr } = await runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });

  assert.equal(code, 0, stderr.join('\n'));
  assert.deepEqual(gitState(root), before);
  assert.deepEqual(tempLeft(), []);
  return untar([...fake.uploads.values()].at(-1));
}

test('TC-run-in-the-cloud-05 a secret file staged with git add -A and never committed does not go, and the index keeps it', async () => {
  const { root, api } = secretWorld();
  writeFiles(root, { 'app/dart_defines.json': SECRETS['app/dart_defines.json'] });
  git(root, 'add', '-A');

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files), []);
  assert.ok(files.has('api/new_test.py'));
  assert.equal(git(root, 'show', ':.env'), SECRETS['.env']);
});

test('TC-run-in-the-cloud-05 a secret file on disk in another letter case does not go', async () => {
  const { root, api } = secretWorld();
  rmSync(join(root, '.env'));
  writeFiles(root, { '.ENV': SECRETS['.env'], 'App/dart_defines.json': SECRETS['app/dart_defines.json'] });

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files), []);
  assert.ok(files.has('api/new_test.py'));
});

test('TC-run-in-the-cloud-05 a secret file committed to HEAD does not go, and HEAD keeps it', async () => {
  const { root, api } = secretWorld();
  git(root, 'add', '.env');
  git(root, 'commit', '-q', '-m', 'secret');

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files), []);
  assert.equal(git(root, 'show', 'HEAD:.env'), SECRETS['.env']);
});
