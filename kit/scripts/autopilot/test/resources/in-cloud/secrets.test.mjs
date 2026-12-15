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

/** The repository of the cases with `secretFiles` naming both secret files unless given and git's letter case rules of Linux. */
function secretWorld(secretFiles = SECRET_FILES) {
  const folders = world({ project: { secretFiles } });
  git(folders.root, 'config', 'core.ignorecase', 'false');
  return folders;
}

/** The paths of the upload that name one of `names` in any letter case. */
const secretsIn = (files, names = SECRET_FILES) => [...files.keys()].filter((path) => names.includes(path.toLowerCase()));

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

test('TC-run-in-the-cloud-05 an entry with "." or empty segments keeps its file out, staged, committed and changed on disk', async () => {
  const { root, api } = secretWorld(['./.env', 'app//x.json']);
  writeFiles(root, { 'app/x.json': '{"KEY":"committed"}' });
  git(root, 'add', 'app/x.json');
  git(root, 'commit', '-q', '-m', 'secret');
  writeFiles(root, { 'app/x.json': '{"KEY":"changed"}' });
  git(root, 'add', '.env');

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files, ['.env', 'app/x.json']), []);
  assert.ok(files.has('api/new_test.py'));
});

test('TC-run-in-the-cloud-05 an entry with a "." segment keeps its file out, committed and new on disk', async () => {
  const { root, api } = secretWorld(['.//.env', 'app/./x.json']);
  git(root, 'add', '.env');
  git(root, 'commit', '-q', '-m', 'secret');
  writeFiles(root, { 'app/x.json': '{"KEY":"new"}' });

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files, ['.env', 'app/x.json']), []);
  assert.ok(files.has('api/new_test.py'));
});

test('TC-run-in-the-cloud-05 a secret file committed outside the cone of a sparse checkout does not go, and HEAD keeps it', async () => {
  const { root, api } = secretWorld();
  writeFiles(root, { 'app/dart_defines.json': SECRETS['app/dart_defines.json'] });
  git(root, 'add', 'app/dart_defines.json');
  git(root, 'commit', '-q', '-m', 'secret');
  git(root, 'sparse-checkout', 'set', '--cone', 'api');

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files), []);
  assert.equal(git(root, 'show', 'HEAD:app/dart_defines.json'), SECRETS['app/dart_defines.json']);
});
