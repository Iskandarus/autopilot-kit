import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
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

/** The paths of the upload that end in .pem in any letter case. */
const pemsIn = (files) => [...files.keys()].filter((path) => path.toLowerCase().endsWith('.pem'));

/** The repository of the pattern cases: `*.pem` in `secretFiles`, k.pem staged at the top, dir/k.pem committed and deep/er/x.PEM new on disk. */
function patternWorld() {
  const folders = secretWorld(['.env', '*.pem']);
  const { root } = folders;
  writeFiles(root, { 'dir/k.pem': 'committed key' });
  git(root, 'add', 'dir/k.pem');
  git(root, 'commit', '-q', '-m', 'key');
  writeFiles(root, { 'k.pem': 'staged key', 'deep/er/x.PEM': 'new key' });
  git(root, 'add', 'k.pem');
  return folders;
}

test('TC-run-in-the-cloud-05 an entry that is a pattern keeps every file it matches out, at the top and in folders', async () => {
  const { root, api } = patternWorld();

  const files = await uploadOf(root, api);

  assert.deepEqual(pemsIn(files), []);
  assert.ok(files.has('api/new_test.py'));
  assert.equal(git(root, 'show', ':k.pem'), 'staged key');
});

test('TC-run-in-the-cloud-05 a pattern entry keeps its files in folders out when git is told to read pathspecs as globs', async () => {
  const { root, api } = patternWorld();
  process.env.GIT_GLOB_PATHSPECS = '1';
  try {
    const files = await uploadOf(root, api);

    assert.deepEqual(pemsIn(files), []);
    assert.ok(files.has('api/new_test.py'));
  } finally {
    delete process.env.GIT_GLOB_PATHSPECS;
  }
});

/** The repository of the ignored cases: `.gitignore` lists `build/` and `ignored`, and `files` are written over the world's. */
function ignoredWorld(ignored, files, secretFiles = SECRET_FILES) {
  const folders = secretWorld(secretFiles);
  writeFiles(folders.root, { '.gitignore': ['build/', ...ignored, ''].join('\n'), ...files });
  return folders;
}

/** The paths of the upload whose text is that of a secret file. */
const leakedIn = (files) => [...files].filter(([, text]) => text.includes('not-for-the-cloud')).map(([path]) => path);

test('TC-cloud-secret-snapshot-01 ignored secret files on disk, as begin leaves them, do not go and the run reaches the cloud', async () => {
  const { root, api } = ignoredWorld(['.env', 'app/dart_defines.json'], SECRETS);

  const files = await uploadOf(root, api);

  assert.ok(files.has('api/new_test.py'));
  assert.deepEqual(secretsIn(files), []);
  assert.deepEqual(leakedIn(files), []);
  for (const [path, text] of Object.entries(SECRETS)) assert.equal(readFileSync(join(root, path), 'utf8'), text);
});

const TRACKED_THOUGH_IGNORED = {
  'staged with git add -f and never committed': () => {},
  'committed': (root) => git(root, 'commit', '-q', '-m', 'secret'),
  'committed and then changed on disk': (root) => {
    git(root, 'commit', '-q', '-m', 'secret');
    writeFiles(root, { 'app/dart_defines.json': '{"KEY":"not-for-the-cloud, changed"}' });
  },
};

for (const [state, leave] of Object.entries(TRACKED_THOUGH_IGNORED)) {
  test(`TC-cloud-secret-snapshot-02 beside an ignored secret file, one git tracks although ignored does not go: ${state}`, async () => {
    const { root, api } = ignoredWorld(['.env', 'app/dart_defines.json'], SECRETS);
    git(root, 'add', '-f', 'app/dart_defines.json');
    leave(root);

    const files = await uploadOf(root, api);

    assert.deepEqual(secretsIn(files), []);
    assert.deepEqual(leakedIn(files), []);
    assert.equal(git(root, 'show', ':app/dart_defines.json'), SECRETS['app/dart_defines.json']);
    if (state !== 'staged with git add -f and never committed') assert.equal(git(root, 'show', 'HEAD:app/dart_defines.json'), SECRETS['app/dart_defines.json']);
  });
}

test('TC-cloud-secret-snapshot-03 ignored files that match a pattern, a folder or another letter case do not go', async () => {
  const names = ['k.pem', 'deep/er/x.PEM', 'keys/a.txt', '.ENV'];
  const { root, api } = ignoredWorld(names, {}, ['*.pem', 'keys', '.env']);
  rmSync(join(root, '.env'));
  writeFiles(root, Object.fromEntries(names.map((name) => [name, 'not-for-the-cloud'])));

  const files = await uploadOf(root, api);

  assert.deepEqual(names.filter((name) => files.has(name)), []);
  assert.deepEqual(leakedIn(files), []);
  assert.ok(files.has('api/new_test.py'));
});

test('TC-cloud-secret-snapshot-04 an ignored secret file, one git does not ignore and an entry with no file: none goes', async () => {
  const { root, api } = ignoredWorld(['.env'], SECRETS, [...SECRET_FILES, 'certs/client.p12']);

  const files = await uploadOf(root, api);

  assert.deepEqual(secretsIn(files), []);
  assert.deepEqual(leakedIn(files), []);
});
