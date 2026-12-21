import { TEMP } from '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { porcelain, snapshot } from '../../kit/support.mjs';
import { KIT_FOLDER, LOCK_FILE, PROJECT_FILES, TAG, bytesOf, git, install, lockOf, releaseSource, sampleProject, sha256, sourceBlob } from '../support.mjs';

const KIT_CLI = join(KIT_FOLDER, 'scripts', 'autopilot', 'kit', 'kit.mjs');
const RULE = '.claude/rules/autopilot-kit.md';
const TEAM_RECORD = '.claude/autopilot-team.lock.json';
const TEAM_CLAUDE = '# Team language\n';
const IGNORE_CLAUDE = '.claude/*\n!.claude/skills/\n!.claude/agents/\n';
const SENTENCES = [
  'A file listed in `autopilot-kit.lock.json` is a kit file',
  'a kit task: the change is made in the kit, the same for every project, and reaches the project with a kit tag',
  "the project's task: the behaviour moves out of the kit into the project's own files, and the kit file stays as the kit ships it",
];

const source = releaseSource();

function withoutRule() {
  const work = join(mkdtempSync(join(TEMP, 'rule-work-')), 'kit');
  git(['clone', '-q', '--no-local', source.bare, work], TEMP);
  git(['rm', '-q', `kit/${RULE}`], work);
  git(['commit', '-q', '-m', 'kit without the rule'], work);
  git(['tag', 'v0-before', 'HEAD'], work);
  git(['push', '-q', source.bare, 'refs/tags/v0-before'], work);
}

withoutRule();

const unchanged = (root) => ({ files: snapshot(root), status: porcelain(root), temp: readdirSync(TEMP).sort() });

const update = (root, ref) => {
  const result = spawnSync(process.execPath, [KIT_CLI, 'update', '--ref', ref, '--project', root], { encoding: 'utf8', windowsHide: true });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

const ignoredLine = (stderr) => stderr.split(/\r?\n/).find((line) => line.includes(RULE));

test('TC-kit-file-rule-01 install of the tagged HEAD locks the rule file with its source hash and installs the two ways verbatim', () => {
  const project = sampleProject();

  const result = install(project, source.url);

  assert.equal(result.code, 0, result.stderr);
  const hash = sha256(sourceBlob(source.bare, RULE));
  assert.equal(lockOf(project).files[RULE], hash);
  assert.equal(sha256(bytesOf(project, RULE)), hash);
  const text = bytesOf(project, RULE).toString('utf8');
  for (const sentence of SENTENCES) assert.ok(text.includes(sentence), sentence);
});

test('TC-kit-file-rule-02 the rule installs beside a team CLAUDE.md the creator recorded, unconditional and directly in .claude/rules/', () => {
  const team = { '.claude/CLAUDE.md': TEAM_CLAUDE, '.claude/agents/backend.md': PROJECT_FILES['.claude/agents/backend.md'] };
  const record = `${JSON.stringify({ files: Object.fromEntries(Object.entries(team).map(([path, text]) => [path, sha256(text)])) }, null, 2)}\n`;
  const project = sampleProject({ ...PROJECT_FILES, '.claude/CLAUDE.md': TEAM_CLAUDE, [TEAM_RECORD]: record });

  const result = install(project, source.url);

  assert.equal(result.code, 0, result.stderr);
  assert.doesNotMatch(`${result.stdout}${result.stderr}`, /which the project owns/);
  assert.equal(bytesOf(project, '.claude/CLAUDE.md').toString('utf8'), TEAM_CLAUDE);
  assert.ok(RULE in lockOf(project).files);
  assert.equal(bytesOf(project, RULE).toString('utf8').split('\n')[0], '# Kit files');
});

test('TC-kit-file-rule-06 install refuses a kit file the project ignores and writes nothing', () => {
  const project = sampleProject({ ...PROJECT_FILES, '.gitignore': IGNORE_CLAUDE });
  const before = unchanged(project);

  const result = install(project, source.url);

  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stderr, /install refused, nothing changed/);
  assert.match(ignoredLine(result.stderr) ?? '', /ignored by git.*the project's \.gitignore must keep it/);
  assert.deepEqual(unchanged(project), before);
});

test('TC-kit-file-rule-06 an update to a tag that adds a kit file the project ignores refuses and leaves the lock', () => {
  const project = sampleProject({ ...PROJECT_FILES, '.gitignore': IGNORE_CLAUDE });
  const installed = install(project, source.url, 'v0-before');
  assert.equal(installed.code, 0, installed.stderr);
  git(['add', '-A'], project);
  git(['commit', '-q', '-m', 'install the kit before the rule'], project);
  const lock = bytesOf(project, LOCK_FILE);
  const before = unchanged(project);

  const result = update(project, TAG);

  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stderr, /update refused, nothing changed/);
  assert.match(ignoredLine(result.stderr) ?? '', /ignored by git.*the project's \.gitignore must keep it/);
  assert.deepEqual(bytesOf(project, LOCK_FILE), lock);
  assert.deepEqual(unchanged(project), before);
});

test('TC-kit-file-rule-06 with .claude/rules/ kept by the .gitignore the install exits 0 and the rule file is untracked, not ignored', () => {
  const project = sampleProject({ ...PROJECT_FILES, '.gitignore': `${IGNORE_CLAUDE}!.claude/rules/\n` });

  const result = install(project, source.url);

  assert.equal(result.code, 0, result.stderr);
  assert.ok(porcelain(project).includes(`?? ${RULE}`), porcelain(project).join('\n'));
});

test('TC-kit-file-rule-07 a negation that keeps the rule file itself lets the install write it untracked, not ignored', () => {
  const project = sampleProject({ ...PROJECT_FILES, '.gitignore': `.claude/rules/*\n!${RULE}\n` });

  const result = install(project, source.url);

  assert.equal(result.code, 0, result.stderr);
  assert.equal(sha256(bytesOf(project, RULE)), lockOf(project).files[RULE]);
  assert.ok(porcelain(project).includes(`?? ${RULE}`), porcelain(project).join('\n'));
});
