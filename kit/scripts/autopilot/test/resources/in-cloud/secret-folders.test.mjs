import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fakeAws, git, restoreRunner, untar } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { wrapRunner } from '../../../shell.mjs';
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

test('TC-secret-pattern-folders-06 a range that begins at an upper case letter keeps its files out in either case', async () => {
  const files = ['r/s_', 'r/Sz', 'q/b/k'];
  const { root, api } = folderWorld(['r/[S][Z-_]', 'q/[a-C]'], files);

  assertNotSent(await uploadOf(root, api), files);
});

test('TC-secret-pattern-folders-07 a "*" that crosses folders keeps its files out beside a **/ at zero folders', async () => {
  const files = [
    'secrets/k.pem', 'secrets/a/k.pem', 'x/secrets/a/k.pem', 'a/key/d/k.p12', 'a/b/key/d/k.p12', 'env/x/local', 'q/env/x/local',
    'b/k/z', 'b/q/k/z', 'p/b/k/z', 'p/b/q/k/z',
  ];
  const { root, api } = folderWorld(['**/secrets/*.pem', 'a/**/key/*.p12', '**/env*local', '**/b/**/k*z'], files);

  assertNotSent(await uploadOf(root, api), files);
});

const KEY = '\u043a\u043b\u044e\u0447';
const KEY_STEM = KEY.slice(0, 3);
const ZHE = '\u0436';

test('TC-secret-pattern-folders-08 "?" and a bracket keep out the folders and files whose name has a Cyrillic letter there', async () => {
  const files = [
    `${KEY}/s`, `${KEY}/d/s`, `a/${KEY}`, `b/${ZHE}1/s`, `b/${ZHE}1/d/s`, `c/${ZHE}.pem`, `d/${ZHE}/s`, `e/${ZHE}/s`, `f/${ZHE}/s`,
  ];
  const entries = [`${KEY_STEM}?`, `a/${KEY_STEM}?`, `b/[${ZHE}]1`, `c/[x${ZHE}].pem`, 'd/[!x]', 'e/[[:alpha:]]', 'f/[\u0430-\u044f]'];
  const { root, api } = folderWorld(entries, files);

  assertNotSent(await uploadOf(root, api), files);
});

test('TC-secret-pattern-folders-08 "?" and a bracket stand for one letter, so a longer or another name is sent', async () => {
  const files = [`${KEY}${ZHE}/s`, `${KEY_STEM}/s`, `b/${ZHE}${ZHE}1/s`, 'b/x1/s', `c/${ZHE}/s`];
  const { root, api } = folderWorld([`${KEY_STEM}?`, `b/[${ZHE}]1`, 'c/[a-z]'], files);

  const sent = await uploadOf(root, api);

  assert.deepEqual(files.filter((name) => !sent.has(name)), []);
});

test('TC-secret-pattern-folders-09 400 entries keep their files out', async () => {
  const entries = Array.from({ length: 400 }, (_, at) => `packages/App${at + 1}/config/secret-values.json`);
  const files = [entries[0], entries.at(-1)];
  const { root, api } = folderWorld(entries, files);

  assertNotSent(await uploadOf(root, api), files);
});

test('a pattern below a folder whose name has brackets keeps its files out', async () => {
  const files = ['app/[id]/k.pem', 'app/[id]/d/k.pem', 'web/[[...slug]]/k.pem', 'lib/[!a]/k.pem'];
  const { root, api } = folderWorld(['app/[id]/*.pem', 'web/[[...slug]]/*.pem', 'lib/[!a]/*.pem'], files);

  assertNotSent(await uploadOf(root, api), files);
});

test('a pattern of files takes out no file that only resembles it', async () => {
  const files = ['k.pem.txt', 'kpem', 'mysecrets/k.key', 'secrets/k.key.md', 'a+b/xc', 'aab/c'];
  const { root, api } = folderWorld(['*.pem', '**/secrets/*.key', 'a+b/c'], files);

  const sent = await uploadOf(root, api);

  assert.deepEqual(files.filter((name) => !sent.has(name)), []);
});

test('a secret file git leaves in the copy of the index stops the run, and nothing is sent', async () => {
  const { api } = folderWorld(['keys'], ['keys/s']);
  const fake = fakeAws();
  const unwrap = wrapRunner((next, command, args, options) => (args[0] === 'update-index' ? { ok: true, status: 0, timedOut: false, stdout: '', stderr: '' } : next(command, args, options)));
  try {
    const { code, last } = await runCloud(['--cwd', api, '--', 'pytest', '-q']);

    assert.equal(code, 125);
    assert.match(last, /git update-index left files of secretFiles in the copy of the index: 1/);
    assert.equal(fake.uploads.size, 0);
    assert.deepEqual(tempLeft(), []);
  } finally {
    unwrap();
  }
});
