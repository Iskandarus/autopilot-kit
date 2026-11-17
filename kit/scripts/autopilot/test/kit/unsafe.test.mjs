import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathProblem, readManifest } from '../../kit/manifest.mjs';
import { LOCK_FILE, MANIFEST_V1, commitAll, kit, kitSource, lockOf, porcelain, sampleProject, sha256, snapshot } from './support.mjs';

const source = kitSource();

const gitIn = (bare, args, input) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: bare, input, encoding: 'utf8' }).trim();

function withEntry(bare, tree, [name, ...rest], mode, blob) {
  const listing = tree ? gitIn(bare, ['ls-tree', '-z', tree]).split('\0').filter(Boolean) : [];
  const named = (line) => line.slice(line.indexOf('\t') + 1) === name;
  const entry = rest.length === 0 ? `${mode} blob ${blob}` : `040000 tree ${withEntry(bare, listing.find(named)?.split(/[ \t]/)[2], rest, mode, blob)}`;
  return gitIn(bare, ['mktree', '-z'], [...listing.filter((line) => !named(line)), `${entry}\t${name}`, ''].join('\0'));
}

/** Tags in the bare source a commit of v1's tree with `entries` put in by plumbing, which takes paths and modes a commit from a work tree refuses. */
function tagCrafted(tag, entries) {
  let tree = gitIn(source.bare, ['rev-parse', 'v1^{tree}']);
  for (const { path, mode = '100644', text } of entries) tree = withEntry(source.bare, tree, path.split('/'), mode, gitIn(source.bare, ['hash-object', '-w', '--stdin'], text));
  gitIn(source.bare, ['update-ref', `refs/tags/${tag}`, gitIn(source.bare, ['commit-tree', tree, '-m', tag])]);
}

function assertRefusedUnchanged(root, args, cause) {
  const files = snapshot(root);
  const status = porcelain(root);
  const temp = readdirSync(TEMP).sort();
  const beside = readdirSync(dirname(root)).sort();

  const result = kit(root, ...args);

  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stderr, /refused, nothing changed/);
  assert.match(result.stderr, cause);
  assert.deepEqual(snapshot(root), files);
  assert.deepEqual(porcelain(root), status);
  assert.deepEqual(readdirSync(TEMP).sort(), temp);
  assert.deepEqual(readdirSync(dirname(root)).sort(), beside);
}

test('install refuses a tag whose tree climbs out of the project with a .. path and writes nothing', () => {
  tagCrafted('crafted-dotdot', [{ path: 'scripts/autopilot/../../../escaped.mjs', text: 'export const escaped = true;\n' }]);
  const root = sampleProject();

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'crafted-dotdot'], /scripts\/autopilot\/\.\.\/\.\.\/\.\.\/escaped\.mjs, which has an empty, \. or \.\. part/);
});

test('install refuses a tag that writes into .GIT, the git folder on a case-insensitive disk, and writes nothing', () => {
  tagCrafted('crafted-git', [
    { path: 'autopilot-kit.json', text: JSON.stringify({ ...MANIFEST_V1, files: [...MANIFEST_V1.files, '.GIT/hooks/'] }) },
    { path: '.GIT/hooks/pre-commit', mode: '100755', text: '#!/bin/sh\necho planted\n' },
  ]);
  const root = sampleProject();

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'crafted-git'], /\.GIT\/hooks\/pre-commit, which lies inside the git folder/);
  assert.equal(existsSync(join(root, '.git/hooks/pre-commit')), false);
});

test('install refuses a tag that ships a kit file as a symlink and writes nothing', () => {
  tagCrafted('crafted-link', [{ path: 'scripts/autopilot/link.mjs', mode: '120000', text: '../../../outside.mjs' }]);
  const root = sampleProject();

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'crafted-link'], /the kit ships scripts\/autopilot\/link\.mjs as a symlink/);
});

test('install refuses to write through a symlinked folder of the project and writes nothing on either side', () => {
  const root = sampleProject();
  const outside = mkdtempSync(join(TEMP, 'kit-outside-'));
  symlinkSync(outside, join(root, 'scripts'), 'junction');

  assertRefusedUnchanged(root, ['install', '--from', source.url, '--ref', 'v1'], /scripts\/autopilot\/gates\.mjs lies behind the symlink scripts in the project/);
  assert.deepEqual(readdirSync(outside), []);
});

test('update refuses a lock that names a file outside the project and removes nothing', () => {
  const root = sampleProject();
  assert.equal(kit(root, 'install', '--from', source.url, '--ref', 'v1').code, 0);
  const outside = join(dirname(root), 'outside.mjs');
  writeFileSync(outside, 'export const outside = true;\n');
  const lock = lockOf(root);
  lock.files['../outside.mjs'] = sha256('export const outside = true;\n');
  writeFileSync(join(root, LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`);
  commitAll(root, 'install the kit at v1 with a lock naming a file outside');

  assertRefusedUnchanged(root, ['update', '--ref', 'v2'], /autopilot-kit\.lock\.json names \.\.\/outside\.mjs, which has an empty, \. or \.\. part/);
  assert.equal(existsSync(outside), true);
});

test('a path is refused when it is absolute, has an empty, . or .. part or starts in the git folder in any case', () => {
  const refused = ['/etc/x', '\\x', 'C:/x', 'c:x', 'a//b', './a', 'a/./b', 'a/..', 'a\\..\\b', '.git', '.Git/config', '.git./hooks/x', 'GIT~1/hooks/x'];
  const allowed = ['.githooks/commit-msg', 'scripts/autopilot/skill.mjs', 'a/.git/b', 'a..b/c'];

  assert.deepEqual(refused.filter((path) => !pathProblem(path)), []);
  assert.deepEqual(allowed.filter((path) => pathProblem(path)), []);
});

test('a manifest root is refused unless it is a folder ending in a slash', () => {
  const rootOf = (root) => () => readManifest(JSON.stringify({ root, files: ['scripts/'] }));

  assert.throws(rootOf('a/**/*.x'), /root must be a folder ending in \//);
  assert.throws(rootOf('kit'), /root must be a folder ending in \//);
  assert.equal(rootOf('kit/')().root, 'kit/');
});
