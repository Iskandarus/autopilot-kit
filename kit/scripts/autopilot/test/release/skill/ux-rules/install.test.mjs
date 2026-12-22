import { SKILL_FILES, SKILL_PATH } from './support.mjs';
import { KIT_FOLDER, TEMP, bytesOf, git, install, lockOf, sampleProject, sha256 } from '../../support.mjs';
import { kitRepository } from '../../source/kit-repository.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const KIT_CLI = join(KIT_FOLDER, 'scripts', 'autopilot', 'kit', 'kit.mjs');
const PATHS = SKILL_FILES.map((file) => `${SKILL_PATH}/${file}`);

function sourceWithOlderKit() {
  const work = join(mkdtempSync(join(TEMP, 'ux-work-')), 'kit');
  git(['clone', '-q', '--no-local', kitRepository(), work], TEMP);
  git(['tag', 'v0-new', 'HEAD'], work);
  const manifest = readFileSync(join(work, 'autopilot-kit.json'), 'utf8');
  writeFileSync(join(work, 'autopilot-kit.json'), manifest.replace(`"${SKILL_PATH}/", `, ''));
  git(['rm', '-r', '-q', `kit/${SKILL_PATH}`], work);
  git(['commit', '-q', '-am', 'older kit'], work);
  git(['tag', 'v0-old', 'HEAD'], work);
  const bare = join(mkdtempSync(join(TEMP, 'ux-source-')), 'kit.git');
  git(['clone', '-q', '--bare', '--no-local', work, bare], TEMP);
  return { bare, url: pathToFileURL(bare).href };
}

const source = sourceWithOlderKit();
const blob = (path) => execFileSync('git', ['cat-file', 'blob', `v0-new:kit/${path}`], { cwd: source.bare });

function assertSkill(root) {
  const lock = lockOf(root);
  for (const path of PATHS) {
    assert.deepEqual(bytesOf(root, path), blob(path), path);
    assert.equal(lock.files[path], sha256(blob(path)), path);
  }
}

test('TC-ux-rules-skill-05 an install of HEAD writes the five files of the skill and locks them', () => {
  const root = sampleProject();

  const result = install(root, source.url, 'v0-new');

  assert.equal(result.code, 0, result.stderr);
  assertSkill(root);
});

test('TC-ux-rules-skill-05 an update from a kit without the skill writes the five files and locks them', () => {
  const root = sampleProject();
  const first = install(root, source.url, 'v0-old');
  assert.equal(first.code, 0, first.stderr);
  assert.deepEqual(PATHS.filter((path) => existsSync(join(root, path)) || path in lockOf(root).files), []);
  git(['add', '-A'], root);
  git(['commit', '-q', '-m', 'install the older kit'], root);

  const result = spawnSync(process.execPath, [KIT_CLI, 'update', '--from', source.url, '--ref', 'v0-new', '--project', root], { encoding: 'utf8', windowsHide: true });

  assert.equal(result.status, 0, result.stderr);
  assertSkill(root);
});
