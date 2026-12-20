import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WORD_LIST, scanNeutral } from './scan.mjs';
import { FORBIDDEN } from './words.mjs';

const REPOSITORY = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', '..');
const [PROJECT, SHORT, PROGRAMMING, OWNER] = FORBIDDEN.map(({ name }) => name);
const PROGRAMMING_SLASH = PROGRAMMING.replace('\\', '/');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
const found = (hits) => hits.map(({ path, line, text }) => [path, line, text]);

function tree({ tracked, untracked = {} }) {
  const root = mkdtempSync(join(tmpdir(), 'neutral-text-'));
  git(root, 'init', '-q');
  for (const [files, add] of [[tracked, true], [untracked, false]]) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      if (add) git(root, 'add', path);
    }
  }
  return root;
}

test('TC-kit-neutral-text-01 the files git tracks under kit/ carry no name of the project the kit came from', () => {
  assert.deepEqual(found(scanNeutral(REPOSITORY)), []);
});

test('TC-kit-neutral-text-01 the examples are neutral and the skill names the board by project.number', () => {
  const config = JSON.parse(readFileSync(join(REPOSITORY, 'kit', 'autopilot.config.json'), 'utf8'));
  const skill = readFileSync(join(REPOSITORY, 'kit', '.claude', 'skills', 'autopilot', 'SKILL.md'), 'utf8');
  const host = readFileSync(join(REPOSITORY, 'kit', 'docs', 'workflow', 'autopilot', 'host.md'), 'utf8');

  assert.equal(config.repository, 'example-owner/example-project');
  assert.deepEqual(config.project, { owner: 'example-owner', number: 1 });
  assert.equal(config.worktrees.folder, '../example-wt');
  assert.match(skill, /GitHub Project \(the `project\.number` of `autopilot\.config\.json`\)/);
  assert.ok(host.includes('example-project session 1 start 3f2a9c1e'));
});

test('TC-kit-neutral-text-02 every hit is a finding that names its file, line and matched text', () => {
  const lines = [`cd /d ${PROGRAMMING}\\${PROJECT}`, `../${SHORT}-wt`, `${PROGRAMMING_SLASH}/x`, `${OWNER}/${PROJECT}`, `${SHORT.toUpperCase()} relay 1`];
  const root = tree({ tracked: { 'kit/docs/x.md': `a\nb\n${lines.join('\n')}\n` } });

  assert.deepEqual(found(scanNeutral(root)), [
    ['kit/docs/x.md', 3, PROGRAMMING],
    ['kit/docs/x.md', 3, PROJECT],
    ['kit/docs/x.md', 4, SHORT],
    ['kit/docs/x.md', 5, PROGRAMMING_SLASH],
    ['kit/docs/x.md', 6, OWNER],
    ['kit/docs/x.md', 6, PROJECT],
    ['kit/docs/x.md', 7, SHORT.toUpperCase()],
  ]);
});

test('TC-kit-neutral-text-03 an untracked file, a file outside kit/ and the word list are not scanned, any other tracked kit file is', () => {
  const root = tree({
    tracked: { [WORD_LIST]: `${PROJECT}\n`, 'scripts/x.mjs': `${PROJECT}\n`, 'autopilot.config.json': `${OWNER}/${PROJECT}\n`, 'kit/docs/clean.md': 'example-project\n' },
    untracked: { 'kit/docs/local.md': `${PROJECT}\n` },
  });

  assert.deepEqual(scanNeutral(root), []);

  writeFileSync(join(root, 'kit/docs/other.md'), `see ${PROJECT}\n`);
  git(root, 'add', 'kit/docs/other.md');

  assert.deepEqual(found(scanNeutral(root)), [['kit/docs/other.md', 1, PROJECT]]);
});
