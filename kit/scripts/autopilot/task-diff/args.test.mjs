import '../test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { TEMP } from '../test/support/sandbox.mjs';
import { patchIdOf } from '../parallel/testing/verdicts.mjs';
import { run } from '../shell.mjs';
import { changedPathsArgs, diffEnvironment, pathsOf, patchTextArgs } from './args.mjs';
import { settingsIn, withSettings } from '../test/task-diff/settings.mjs';

const base = mkdtempSync(join(TEMP, 'task-diff-'));
const repo = join(base, 'repo');
after(() => rmSync(base, { recursive: true, force: true }));

const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const put = (path, bytes) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), bytes);
};

mkdirSync(repo);
git('init', '-q', '-b', 'main');
for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) git('config', key, value);
const lines = Array.from({ length: 30 }, (_, at) => `line ${at}\n`).join('');
const picture = (fill) => Buffer.from([0x89, 0x50, 0x00, 0x01, ...Array(200).fill(fill)]);
put('api/a.py', lines);
put('docs/my notes.md', 'one\n');
put('docs/\u0436.md', 'one\n');
put('web/keep.txt', 'x\n');
put('web/logo.png', picture(1));
put('api/spread.py', lines);
const sub = join(repo, 'vendor', 'sub');
const inSub = (...args) => execFileSync('git', args, { cwd: sub, encoding: 'utf8' });
mkdirSync(sub, { recursive: true });
inSub('init', '-q', '-b', 'main');
for (const [key, value] of [['user.name', 'T'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']]) inSub('config', key, value);
writeFileSync(join(sub, 'f.txt'), 'one\n');
inSub('add', '.');
inSub('commit', '-q', '-m', 'Sub one');
git('add', '.');
git('commit', '-q', '-m', 'Start');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
git('switch', '-q', '-c', 'task');
mkdirSync(join(repo, 'web'), { recursive: true });
git('mv', 'api/a.py', 'web/a.py');
put('docs/my notes.md', 'one\ntwo\n');
put('docs/\u0436.md', 'one\ntwo\n');
put('web/keep.txt', 'x\ny\n');
put('web/logo.png', picture(2));
put('api/spread.py', lines.replace('line 2\n', 'changed 2\n').replace('line 12\n', 'changed 12\n'));
writeFileSync(join(sub, 'f.txt'), 'two\n');
inSub('commit', '-qam', 'Sub two');
git('add', '.');
git('commit', '-q', '-m', 'Move and edit');

const SETTINGS = settingsIn(base);
const WANTED = ['api/a.py', 'api/spread.py', 'docs/my notes.md', 'docs/\u0436.md', 'vendor/sub', 'web/a.py', 'web/keep.txt', 'web/logo.png'];
const inRepo = (settings, action) => withSettings(git, settings, action);
const pathsIn = (folder) => pathsOf(run('git', changedPathsArgs('refs/remotes/origin/main...HEAD'), { cwd: folder, env: diffEnvironment() }).stdout).sort();

for (const [name, settings] of SETTINGS) {
  test(`TC-task-diff-settings-02 the changed paths come whole, a moved file by both paths, with ${name}`, () => {
    const folder = name === 'diff.relative=true' ? join(repo, 'docs') : repo;
    assert.deepEqual(inRepo(settings, () => pathsIn(folder)), WANTED);
  });

  test(`TC-task-diff-settings-03 the patch id of a change with a changed binary file is the same with ${name}`, () => {
    const plain = patchIdOf(repo, 'HEAD');
    assert.match(plain, /^[0-9a-f]{40}$/);
    assert.equal(inRepo(settings, () => patchIdOf(repo, 'HEAD')), plain);
  });
}

test('TC-task-diff-settings-03 the patch id is the same with GIT_DIFF_OPTS naming another context', () => {
  const plain = patchIdOf(repo, 'HEAD');
  process.env.GIT_DIFF_OPTS = '-u0';
  try {
    assert.equal(patchIdOf(repo, 'HEAD'), plain);
  } finally {
    delete process.env.GIT_DIFF_OPTS;
  }
});

test('the patch text keeps a changed binary file out of the text', () => {
  assert.ok(!patchTextArgs('r').includes('--text'));
  const text = run('git', patchTextArgs('refs/remotes/origin/main...HEAD'), { cwd: repo }).stdout;
  assert.match(text, /GIT binary patch|Binary files/);
});
