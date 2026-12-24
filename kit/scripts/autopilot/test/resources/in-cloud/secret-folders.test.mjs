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

const SECRET = 'not-for-the-cloud';

/** The repository of the cases: `secretFiles` as given, git's letter case rules of Linux, no other secret file and each of `files` holding the secret text. */
function folderWorld(secretFiles, files) {
  const folders = world({ project: { secretFiles } });
  git(folders.root, 'config', 'core.ignorecase', 'false');
  rmSync(join(folders.root, '.env'));
  writeFiles(folders.root, Object.fromEntries(files.map((name) => [name, `${SECRET} ${name}`])));
  return folders;
}

async function uploadOf(root, api) {
  const before = gitState(root);
  const clock = fakeClock();
  const fake = fakeAws({ clock });

  const { code, stderr } = await runCloud(['--cwd', api, '--', 'pytest', '-q'], { clock });

  assert.equal(code, 0, stderr.join('\n'));
  assert.deepEqual(gitState(root), before);
  assert.deepEqual(tempLeft(), []);
  const sent = untar([...fake.uploads.values()].at(-1));
  assert.ok(sent.has('api/new_test.py'));
  return sent;
}

function assertNotSent(sent, names) {
  assert.deepEqual(names.filter((name) => sent.has(name)), []);
  assert.deepEqual([...sent].filter(([, text]) => text.includes(SECRET)).map(([path]) => path), []);
}

const STATES = {
  'committed': (root, files) => {
    git(root, 'add', '--', ...files);
    git(root, 'commit', '-q', '-m', 'secret');
  },
  'staged': (root, files) => git(root, 'add', '--', ...files),
  'untracked': () => {},
  'intent-to-add': (root, files) => git(root, 'add', '-N', '--', ...files),
};

const FOLDER_ENTRIES = ['*/private', 'a/key?', 'config/[s]ec'];
const UNDER_FOLDERS = ['a/private/x.txt', 'a/private/d/e/y.txt', 'b/c/private/z', 'a/key1/s', 'a/key1/d/s', 'config/sec/s'];

for (const [state, leave] of Object.entries(STATES)) {
  test(`TC-secret-pattern-folders-01 no file under a folder a pattern names goes: ${state}`, async () => {
    const { root, api } = folderWorld(FOLDER_ENTRIES, UNDER_FOLDERS);
    leave(root, UNDER_FOLDERS);

    assertNotSent(await uploadOf(root, api), UNDER_FOLDERS);
  });
}

test('TC-secret-pattern-folders-02 a pattern with **/ keeps its folders and files out at zero folders too', async () => {
  const files = ['priv/p', 'x/priv/p', 'x/y/priv/d/p', 'a/key/s', 'a/b/c/key/s', 'client.p12', 'd/client.p12'];
  const { root, api } = folderWorld(['**/priv', 'a/**/key', '**/*.p12'], files);

  assertNotSent(await uploadOf(root, api), files);
});

test('TC-secret-pattern-folders-03 a file that only resembles a folder a pattern names is sent', async () => {
  const files = ['a/private.txt', 'a/privateer/n', 'private/top.txt', 'a/key12/s', 'a/key/s', 'config/xec/s'];
  const { root, api } = folderWorld(FOLDER_ENTRIES, files);

  const sent = await uploadOf(root, api);

  assert.deepEqual(files.filter((name) => !sent.has(name)), []);
});

test('TC-secret-pattern-folders-04 folders in another letter case outside the cone of a sparse checkout do not go, and HEAD keeps them', async () => {
  const files = ['app/private/x.txt', 'priv/p'];
  const { root, api } = folderWorld(['*/Private', '**/PRIV'], files);
  STATES.committed(root, files);
  git(root, 'sparse-checkout', 'set', '--cone', 'api');

  assertNotSent(await uploadOf(root, api), files);
  for (const name of files) assert.equal(git(root, 'show', `HEAD:${name}`), `${SECRET} ${name}`);
});

test('TC-secret-pattern-folders-06 an upper case letter inside brackets keeps its folders and files out too', async () => {
  const files = ['config/sec/s', 'app/Priv/p', 'k.pem', 'd/K.pem'];
  const { root, api } = folderWorld(['config/[S]ec', '*/[P]riv', '[K].pem', '**/[K].pem'], files);

  assertNotSent(await uploadOf(root, api), files);
});
