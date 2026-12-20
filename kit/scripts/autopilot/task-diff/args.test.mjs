import '../test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { TEMP } from '../test/support/sandbox.mjs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { patchIdOf } from '../parallel/testing/verdicts.mjs';
import { run } from '../shell.mjs';
import { changedPathsArgs, pathsOf } from './args.mjs';

const base = mkdtempSync(join(TEMP, 'task-diff-'));
const repo = join(base, 'repo');
after(() => rmSync(base, { recursive: true, force: true }));

const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const put = (path, text) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
};

mkdirSync(repo);
git('init', '-q', '-b', 'main');
for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) git('config', key, value);
const lines = Array.from({ length: 30 }, (_, at) => `line ${at}\n`).join('');
put('api/a.py', lines);
put('docs/my notes.md', 'one\n');
put('docs/\u0436.md', 'one\n');
put('web/keep.txt', 'x\n');
git('add', '.');
git('commit', '-q', '-m', 'Start');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
git('switch', '-q', '-c', 'task');
mkdirSync(join(repo, 'web'), { recursive: true });
git('mv', 'api/a.py', 'web/a.py');
put('docs/my notes.md', 'one\ntwo\n');
put('docs/\u0436.md', 'one\ntwo\n');
put('web/keep.txt', 'x\ny\n');
git('add', '.');
git('commit', '-q', '-m', 'Move and edit');

const SETTINGS = [
  ['no setting', []],
  ['diff.renames=false', [['diff.renames', 'false']]],
  ['diff.renames=copies', [['diff.renames', 'copies']]],
  ['core.quotePath=true', [['core.quotePath', 'true']]],
  ['core.quotePath=false', [['core.quotePath', 'false']]],
  ['diff.relative=true', [['diff.relative', 'true']]],
  ['color.ui=always', [['color.ui', 'always']]],
  ['diff.noprefix=true', [['diff.noprefix', 'true']]],
  ['diff.mnemonicPrefix=true', [['diff.mnemonicPrefix', 'true']]],
  ['diff.algorithm=patience', [['diff.algorithm', 'patience']]],
  ['diff.context=0', [['diff.context', '0']]],
  ['diff.external naming a program that prints nothing', [['diff.external', 'true']]],
];

const withSettings = (settings, action) => {
  for (const [key, value] of settings) git('config', key, value);
  try {
    return action();
  } finally {
    for (const [key] of settings) git('config', '--unset', key);
  }
};

const pathsIn = (folder) => pathsOf(run('git', changedPathsArgs('refs/remotes/origin/main...HEAD'), { cwd: folder }).stdout).sort();

const WANTED = ['api/a.py', 'docs/my notes.md', 'docs/\u0436.md', 'web/a.py', 'web/keep.txt'];

for (const [name, settings] of SETTINGS) {
  test(`TC-task-diff-settings-01 and 02 the changed paths come whole, a moved file by both paths, with ${name}`, () => {
    const folder = name === 'diff.relative=true' ? join(repo, 'docs') : repo;
    assert.deepEqual(withSettings(settings, () => pathsIn(folder)), WANTED);
  });

  test(`TC-task-diff-settings-03 the patch id of the change is the same with ${name}`, () => {
    const plain = patchIdOf(repo, 'HEAD');
    assert.match(plain, /^[0-9a-f]{40}$/);
    assert.equal(withSettings(settings, () => patchIdOf(repo, 'HEAD')), plain);
  });
}
