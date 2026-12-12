import { TEMP, KIT_FOLDER, LOCK_FILE, bytesOf, git, install, lockOf, sampleProject, sha256 } from '../support.mjs';
import { kitRepository } from '../source/kit-repository.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const KIT_CLI = join(KIT_FOLDER, 'scripts', 'autopilot', 'kit', 'kit.mjs');
const SKILL = '.claude/skills/autopilot/SKILL.md';

function sourceWithOlderKit() {
  const work = join(mkdtempSync(join(TEMP, 'neutral-work-')), 'kit');
  git(['clone', '-q', '--no-local', kitRepository(), work], TEMP);
  git(['tag', 'v0-new', 'HEAD'], work);
  appendFileSync(join(work, 'kit', SKILL), '\nA line only the older kit carries.\n');
  git(['commit', '-q', '-am', 'older kit'], work);
  git(['tag', 'v0-old', 'HEAD'], work);
  const bare = join(mkdtempSync(join(TEMP, 'neutral-source-')), 'kit.git');
  git(['clone', '-q', '--bare', '--no-local', work, bare], TEMP);
  return { bare, url: pathToFileURL(bare).href };
}

function installedAtOlderKit(source) {
  const root = sampleProject();
  assert.equal(install(root, source.url, 'v0-old').code, 0);
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'install the older kit'], root);
  return root;
}

const update = (root, source) => {
  const result = spawnSync(process.execPath, [KIT_CLI, 'update', '--from', source.url, '--ref', 'v0-new', '--project', root], { encoding: 'utf8', windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const newSkill = (source) => execFileSync('git', ['cat-file', 'blob', `v0-new:kit/${SKILL}`], { cwd: source.bare, maxBuffer: 64 * 1024 * 1024 });

test('TC-kit-neutral-text-06 an update over an edited skill refuses, names the file and leaves its bytes and the lock', () => {
  const source = sourceWithOlderKit();
  const root = installedAtOlderKit(source);
  appendFileSync(join(root, SKILL), '\nA local edit.\n');
  const skillBefore = bytesOf(root, SKILL);
  const lockBefore = bytesOf(root, LOCK_FILE);

  const result = update(root, source);

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /\.claude\/skills\/autopilot\/SKILL\.md of the kit was edited in the project/);
  assert.deepEqual(bytesOf(root, SKILL), skillBefore);
  assert.deepEqual(bytesOf(root, LOCK_FILE), lockBefore);
});

test('TC-kit-neutral-text-06 an update over an unedited skill replaces it and the lock holds its new hash', () => {
  const source = sourceWithOlderKit();
  const root = installedAtOlderKit(source);

  const result = update(root, source);

  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(bytesOf(root, SKILL), newSkill(source));
  assert.equal(lockOf(root).files[SKILL], sha256(newSkill(source)));
  assert.equal(lockOf(root).tag, 'v0-new');
});
