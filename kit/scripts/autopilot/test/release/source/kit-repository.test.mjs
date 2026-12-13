import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { TEMP, git, install, releaseSource, sampleProject } from '../support.mjs';
import { copyWithoutGit } from './copy.mjs';
import { KIT_FOLDER, NO_GIT_REASON, hasGit, kitRepository, skipWithoutGit } from './kit-repository.mjs';

const copy = copyWithoutGit();
after(() => copy.remove());

const KIT_FILES = ['autopilot-kit.json', 'kit/scripts/autopilot/kit/kit.mjs'];
const bytesAt = (bare, tag, path) => execFileSync('git', ['cat-file', 'blob', `${tag}:${path}`], { cwd: bare, maxBuffer: 64 * 1024 * 1024 });

test('TC-kit-suite-linux-01 releaseSource of a tree with no .git tags v1 in a bare source of its files, and install reads it', () => {
  assert.equal(hasGit(copy.root), false);

  const made = releaseSource('v1', copy.kit);

  assert.equal(git(['tag', '-l'], made.bare), 'v1\n');
  for (const path of KIT_FILES) assert.deepEqual(bytesAt(made.bare, 'v1', path), readFileSync(join(copy.root, path)), path);
  const done = install(sampleProject(), made.url, 'v1');
  assert.equal(done.code, 0, done.stderr);
  assert.match(done.stdout.split('\n')[0], /^installed v1: /);
});

test('TC-kit-suite-linux-02 the release and neutral-text tests pass in a copy with no .git', () => {
  const folder = join('kit', 'scripts', 'autopilot', 'test', 'release');
  const files = [join(folder, 'install.test.mjs'), join(folder, 'neutral', 'neutral-text.test.mjs')];
  const { NODE_TEST_CONTEXT, ...outside } = process.env;
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { cwd: copy.root, env: outside, encoding: 'utf8', windowsHide: true });

  assert.equal(result.status, 0, result.stdout.slice(-3000) + result.stderr);
  assert.match(result.stdout, /^# fail 0$/m);
  assert.match(result.stdout, /^# cancelled 0$/m);
  assert.match(result.stdout, /^ok \d+ - TC-kit-to-autopilot-repo-01 /m);
  assert.match(result.stdout, /^ok \d+ - TC-kit-neutral-text-01 /m);
});

test('kitRepository answers the toplevel with a .git and makes one repository of the files without, once', () => {
  const toplevel = mkdtempSync(join(TEMP, 'toplevel-'));
  git(['init'], toplevel);
  mkdirSync(join(toplevel, 'kit'));
  assert.equal(realpathSync.native(kitRepository(join(toplevel, 'kit'))), realpathSync.native(toplevel));

  const made = kitRepository(copy.kit);

  assert.equal(made, kitRepository(copy.kit));
  assert.equal(git(['log', '--format=%s'], made).trim(), 'the files of the kit');
  assert.equal(git(['show', 'HEAD:autopilot-kit.json'], made), readFileSync(join(copy.root, 'autopilot-kit.json'), 'utf8'));
});

test('skipWithoutGit is false with a .git folder or a .git file beside kit/ and the reason without', () => {
  const folder = mkdtempSync(join(TEMP, 'skip-guard-'));
  for (const [name, make] of [['folder', (root) => mkdirSync(join(root, '.git'))], ['file', (root) => writeFileSync(join(root, '.git'), 'gitdir: elsewhere\n')], ['none', () => {}]]) {
    mkdirSync(join(folder, name, 'kit'), { recursive: true });
    make(join(folder, name));
  }

  assert.equal(skipWithoutGit(join(folder, 'folder', 'kit')), false);
  assert.equal(skipWithoutGit(join(folder, 'file', 'kit')), false);
  assert.equal(skipWithoutGit(join(folder, 'none', 'kit')), NO_GIT_REASON);
  assert.equal(skipWithoutGit(), hasGit(join(KIT_FOLDER, '..')) ? false : NO_GIT_REASON);
});
