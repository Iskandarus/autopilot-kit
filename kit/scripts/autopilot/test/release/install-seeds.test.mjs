import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { KIT_FOLDER, PROJECT_FILES, bytesOf, git, install, lockOf, releaseSource, sampleProject } from './support.mjs';
import { hasGit, kitRepository } from './source/kit-repository.mjs';

const KIT_REPOSITORY = kitRepository();
const KIT_HAS_V1 = hasGit(join(KIT_FOLDER, '..')) && git(['tag', '-l', 'v1'], KIT_REPOSITORY).trim() === 'v1';
const SEEDED = ['.github/ISSUE_TEMPLATE/bug.md', '.github/ISSUE_TEMPLATE/config.yml', '.github/ISSUE_TEMPLATE/task.md', 'docs/workflow/test-cases.md', '.mcp.json'];
const SAMPLE_CONFIG = {
  ...JSON.parse(PROJECT_FILES['autopilot.config.json']),
  form: { maxCodePoint: 126, maxFileLines: 350, maxFilesPerFolder: 7, docs: { folder: 'docs/', forbiddenExtensions: ['.html', '.css', '.js'], neverExempt: ['.js'] }, owners: [], otherOwner: 'the author of the change', exemptions: [{ rules: ['non-ascii'], path: 'scripts/autopilot/strings.ru.json', reason: 'the Russian texts of the autopilot, kept in one data file' }, { rules: ['file-length'], path: 'autopilot-kit.lock.json', reason: 'the kit writes one line per kit file into it' }] },
};
const FILES = {
  ...PROJECT_FILES,
  'autopilot.config.json': `${JSON.stringify(SAMPLE_CONFIG, null, 2)}\n`,
  '.github/pull_request_template.md': '## The project template\n',
};

const source = releaseSource('v1');
const project = sampleProject(FILES);
const first = install(project, source.url, 'v1');
const lock = first.code === 0 ? lockOf(project) : { files: {} };

test('TC-kit-seeds-and-v1-01 install --ref v1 writes the seeds the project lacks and keeps its own template', () => {
  assert.equal(first.code, 0, first.stderr);
  const lines = first.stdout.trim().split('\n');
  assert.equal(lines[0], `installed v1: ${Object.keys(lock.files).length} kit files written, 5 seeds written, 1 kept as the project's`);
  for (const path of SEEDED) assert.ok(lines.includes(`seeded ${path}`), `no seeded line for ${path}`);
  assert.equal(lines.filter((line) => line.startsWith('seeded ')).length, 5);
});

test('TC-kit-seeds-and-v1-01 the project template, CLAUDE.md, agent and config stay byte-identical', () => {
  assert.equal(first.code, 0, first.stderr);
  for (const [path, text] of Object.entries(FILES)) assert.equal(bytesOf(project, path).toString('utf8'), text, path);
});

test('TC-kit-seeds-and-v1-01 the form check of the sample passes after a commit, and a second install changes nothing', () => {
  assert.equal(first.code, 0, first.stderr);
  git(['add', '-A'], project);
  git(['commit', '-q', '-m', 'Install the kit'], project);
  const form = spawnSync(process.execPath, ['scripts/check-repo-form.mjs'], { cwd: project, encoding: 'utf8', windowsHide: true });
  assert.equal(form.status, 0, `${form.stdout}${form.stderr}`);
  const again = install(project, source.url, 'v1');
  assert.equal(again.code, 0, again.stderr);
  assert.equal(again.stdout.trim(), 'already at v1');
  assert.equal(git(['status', '--porcelain'], project), '');
});

test('TC-kit-release-test-tag-01 releaseSource tags v1 in a source that holds only that tag, at the kit HEAD', () => {
  const made = releaseSource('v1');
  assert.equal(git(['tag', '-l'], made.bare), 'v1\n');
  assert.equal(git(['rev-parse', 'v1^{commit}'], made.bare), git(['rev-parse', 'HEAD'], KIT_REPOSITORY));
});

test('TC-kit-release-test-tag-02 the source v1 is the kit HEAD, and the kit clone keeps its own v1', { skip: KIT_HAS_V1 ? false : 'the kit clone holds no v1 tag' }, () => {
  const kitTagBefore = git(['rev-parse', 'v1^{commit}'], KIT_REPOSITORY);
  const made = releaseSource('v1');
  assert.equal(git(['rev-parse', 'v1^{commit}'], made.bare), git(['rev-parse', 'HEAD'], KIT_REPOSITORY));
  assert.equal(git(['rev-parse', 'v1^{commit}'], KIT_REPOSITORY), kitTagBefore);
});

test('TC-kit-release-test-tag-03 the default tag and v1 in one process each get their own source, and the kit clone tags stay as they were', () => {
  const tagsBefore = git(['tag', '-l'], KIT_REPOSITORY);
  const defaults = releaseSource();
  const withV1 = releaseSource('v1');
  assert.equal(git(['tag', '-l'], defaults.bare), 'v0-test\n');
  assert.equal(git(['tag', '-l'], withV1.bare), 'v1\n');
  assert.equal(git(['tag', '-l'], KIT_REPOSITORY), tagsBefore);
});
