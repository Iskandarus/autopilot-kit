import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { advance, gitIn, qaRepos, recordCommands } from './support.mjs';

let repos;
let calls;
let context;

const folderOf = (group) => join(repos.base, 'example-wt', `qa-${group}`);
const pubGets = () => calls.filter(({ line }) => line === 'flutter pub get');
const fetches = () => calls.filter(({ line }) => line.includes('fetch_tdlib.ps1'));
const qaFolder = (group, commit) => steps['qa-folder'](context, [group, commit]);

function isDetached(folder) {
  try {
    gitIn(folder, 'symbolic-ref', '-q', 'HEAD');
    return false;
  } catch {
    return true;
  }
}

beforeEach(() => {
  repos = qaRepos();
  calls = recordCommands();
  context = { root: repos.root, stateDir: join(repos.root, '.autopilot') };
});

afterEach(() => replaceRunner(null));

test('TC-qa-own-folder-space-01 qa-folder creates a detached folder at the commit with the untracked files, one DLL fetch and one pub get for desktop', async () => {
  const result = await qaFolder('desktop', repos.first);

  const folder = folderOf('desktop');
  assert.deepEqual(result, { ok: true, created: true, head: repos.first, path: folder });
  assert.equal(gitIn(folder, 'rev-parse', 'HEAD'), repos.first);
  assert.ok(isDetached(folder));
  assert.ok(existsSync(join(folder, 'app', 'dart_defines.json')));
  assert.ok(existsSync(join(folder, 'app', 'android', 'app', 'src', 'main', 'jniLibs', 'x86_64', 'libtdjson.so')));
  assert.equal(fetches().length, 1);
  assert.match(fetches()[0].line, /-Platform windows$/);
  assert.equal(pubGets().length, 1);
});

test('TC-qa-own-folder-space-01 qa-folder for mobile uses qa-mobile and records no DLL fetch', async () => {
  const result = await qaFolder('mobile', repos.first);

  assert.deepEqual(result, { ok: true, created: true, head: repos.first, path: folderOf('mobile') });
  assert.ok(isDetached(folderOf('mobile')));
  assert.equal(fetches().length, 0);
  assert.equal(pubGets().length, 1);
});

const moves = [
  ['only app/lib', 'app/lib/main.dart', 'void main() { run(); }\n', 0],
  ['app/pubspec.yaml', 'app/pubspec.yaml', 'name: demo2\n', 1],
  ['app/pubspec.lock', 'app/pubspec.lock', 'packages: {a: 1}\n', 1],
];

for (const [name, file, text, pubs] of moves) {
  test(`TC-qa-own-folder-space-02 qa-folder moves a used folder to a commit that changes ${name}: probe gone, build and cache kept, ${pubs} pub get`, async () => {
    await qaFolder('desktop', repos.first);
    const folder = folderOf('desktop');
    mkdirSync(join(folder, 'app', 'integration_test'), { recursive: true });
    writeFileSync(join(folder, 'app', 'integration_test', 'probe_test.dart'), 'void main() {}');
    mkdirSync(join(folder, 'app', 'build'), { recursive: true });
    writeFileSync(join(folder, 'app', 'build', 'out.txt'), 'built');
    mkdirSync(join(folder, 'app', '.dart_tool'), { recursive: true });
    writeFileSync(join(folder, 'app', '.dart_tool', 'package_config.json'), '{}');
    const second = advance(repos, file, text);
    calls.length = 0;

    const result = await qaFolder('desktop', second);

    assert.deepEqual(result, { ok: true, created: false, head: second, path: folder });
    assert.equal(gitIn(folder, 'rev-parse', 'HEAD'), second);
    assert.ok(!existsSync(join(folder, 'app', 'integration_test', 'probe_test.dart')));
    assert.equal(readFileSync(join(folder, 'app', 'build', 'out.txt'), 'utf8'), 'built');
    assert.ok(existsSync(join(folder, 'app', '.dart_tool', 'package_config.json')));
    assert.ok(existsSync(join(folder, 'app', 'dart_defines.json')));
    assert.equal(pubGets().length, pubs);
  });
}

test('TC-qa-own-folder-space-03 qa-folder refuses a commit no ref holds, names it, creates nothing and leaves a used folder where it was', async () => {
  const missing = await qaFolder('desktop', 'deadbeef00');
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /deadbeef00/);
  assert.ok(!existsSync(folderOf('desktop')));

  await qaFolder('desktop', repos.first);
  const refused = await qaFolder('desktop', 'deadbeef00');

  assert.equal(refused.ok, false);
  assert.match(refused.reason, /deadbeef00/);
  assert.equal(gitIn(folderOf('desktop'), 'rev-parse', 'HEAD'), repos.first);
});

test('TC-qa-own-folder-space-03 qa-folder refuses a group other than desktop or mobile and lists the groups', async () => {
  const result = await qaFolder('tablet', repos.first);

  assert.equal(result.ok, false);
  assert.match(result.reason, /desktop, mobile/);
  assert.ok(!existsSync(folderOf('tablet')));
});

test('TC-qa-own-folder-space-02 a pub get that fails on the first creation runs again on the retry of the same commit', async () => {
  let broken = true;
  calls = recordCommands((line) => broken && line === 'flutter pub get');

  const failed = await qaFolder('mobile', repos.first);
  broken = false;
  calls.length = 0;
  const retried = await qaFolder('mobile', repos.first);
  const retryPubGets = pubGets().length;
  calls.length = 0;
  const again = await qaFolder('mobile', repos.first);

  assert.equal(failed.ok, false);
  assert.match(failed.reason, /flutter pub get failed/);
  assert.equal(retried.ok, true);
  assert.equal(retryPubGets, 1);
  assert.equal(again.ok, true);
  assert.equal(pubGets().length, 0);
});

test('TC-qa-own-folder-space-02 a pub get that fails after a move to a changed pubspec runs again on the retry', async () => {
  await qaFolder('mobile', repos.first);
  const second = advance(repos, 'app/pubspec.yaml', 'name: demo3\n');
  let broken = true;
  calls = recordCommands((line) => broken && line === 'flutter pub get');
  const failed = await qaFolder('mobile', second);
  broken = false;
  calls.length = 0;

  const retried = await qaFolder('mobile', second);

  assert.equal(failed.ok, false);
  assert.equal(retried.ok, true);
  assert.equal(pubGets().length, 1);
});

test('TC-qa-own-folder-space-03 qa-folder names a failed git fetch in the refusal and still resolves a commit that is local', async () => {
  gitIn(repos.root, 'remote', 'set-url', 'origin', join(repos.base, 'gone.git'));

  const missing = await qaFolder('mobile', 'deadbeef00');
  const local = await qaFolder('mobile', repos.first);

  assert.equal(missing.ok, false);
  assert.match(missing.reason, /git fetch origin failed/);
  assert.match(missing.reason, /deadbeef00/);
  assert.equal(local.ok, true);
});
