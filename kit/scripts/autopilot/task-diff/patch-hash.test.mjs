import { TEMP } from '../test/support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { patchIdOf } from '../parallel/testing/verdicts.mjs';

const repo = mkdtempSync(join(TEMP, 'patch-hash-'));
const NAMES = { GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' };
const git = (args, input = '') => execFileSync('git', args, { cwd: repo, input, encoding: 'utf8', env: { ...process.env, ...NAMES } }).trim();
git(['init', '-q', '-b', 'main']);

const text = (content, mode = '100644') => ({ mode, type: 'blob', content });
const submodule = (digit) => ({ mode: '160000', type: 'commit', id: digit.repeat(40) });

function commit(files, ...parents) {
  const entries = Object.entries(files).map(([path, { mode, type, id, content }]) => `${mode} ${type} ${id ?? git(['hash-object', '-w', '--stdin'], content)}\t${path}\0`);
  const tree = git(['mktree', '-z', '--missing'], entries.join(''));
  return git(['commit-tree', tree, ...parents.flatMap((parent) => ['-p', parent])], 'Change');
}

function idOf(main, files) {
  const base = commit(main);
  git(['update-ref', 'refs/remotes/origin/main', base]);
  return patchIdOf(repo, commit(files, base));
}

const KEEP = { 'keep.txt': text('keep\n') };
const BYTES = Buffer.from([0x89, 0x00, 0x01]);
const OTHER_BYTES = Buffer.from([0x89, 0x00, 0x02]);
const added = (path, file) => ({ main: KEEP, files: { ...KEEP, [path]: file } });
const edited = (before, mode) => ({ main: { a: text(before, mode) }, files: { a: text('new\n', mode) } });

const DIFFERENT = [
  ['a line like a hunk header', added('a.txt', text('@@ -1 +1 @@ one\n')), added('a.txt', text('@@ -2 +2 @@ two\n'))],
  ['a line like an index line before a removed line like a path', edited('index 1111111..2222222\n-- a\n'), edited('index 3333333..4444444\n-- a\n')],
  ['the mode of a changed file', edited('a\n'), edited('a\n', '100755')],
  ['a line like a hunk header after a lone CR', added('a.txt', text('x\r@@ -1 +1 @@ one\n')), added('a.txt', text('x\r@@ -1 +1 @@ two\n'))],
  ['the path of a text file', added('a.txt', text('a\n')), added('b.txt', text('a\n'))],
  ['a path git quotes', added('a\tb', text('a\n')), added('a\tc', text('a\n'))],
  ['a path that is not ASCII', added('\u0436', text('a\n')), added('\u0437', text('a\n'))],
  ['the mode of a new file', added('a.sh', text('a\n')), added('a.sh', text('a\n', '100755'))],
  ['a file and a symbolic link', added('a', text('b')), added('a', text('b', '120000'))],
  ['the bytes of a binary file', added('a.bin', text(BYTES)), added('a.bin', text(OTHER_BYTES))],
  ['the commit of a submodule', added('sub', submodule('1')), added('sub', submodule('2'))],
  [
    'the path of a deleted file',
    { main: { ...KEEP, 'a.txt': text('a\n'), 'b.txt': text('a\n') }, files: { ...KEEP, 'b.txt': text('a\n') } },
    { main: { ...KEEP, 'a.txt': text('a\n'), 'b.txt': text('a\n') }, files: { ...KEEP, 'a.txt': text('a\n') } },
  ],
];

for (const [name, one, two] of DIFFERENT) {
  test(`the id of a change differs with ${name}`, () => {
    const first = idOf(one.main, one.files);
    assert.match(first, /^[0-9a-f]{40}$/);
    assert.notEqual(idOf(two.main, two.files), first);
  });
}

test('the id of a change is the same when main changed the function above it, its line numbers and the blob', () => {
  const lines = (head, changed) => text(`${head}  one\n  two\n  three\n  ${changed}\n  five\n  six\n  seven\n`);
  const on = (head) => idOf({ 'a.js': lines(head, 'four') }, { 'a.js': lines(head, 'changed') });

  assert.equal(on('function other(x) {\n  zero\n  zero\n'), on('function first() {\n'));
});

function idsAroundRebase(main, files, newMain) {
  const base = commit(main);
  const head = commit(files, base);
  const onto = commit(newMain, base);
  git(['update-ref', 'refs/remotes/origin/main', base]);
  const before = patchIdOf(repo, head);
  git(['checkout', '-q', '--detach', head]);
  git(['rebase', '-q', onto]);
  git(['update-ref', 'refs/remotes/origin/main', onto]);
  return { before, after: patchIdOf(repo, git(['rev-parse', 'HEAD'])) };
}

const BETWEEN = [
  ['main inserted a line between two changes, so one hunk became two', ['1', '2', '3', '4', '5', '6'], ['1', '2', '3', 'new', '4', '5', '6']],
  ['main dropped two lines between two changes, so two hunks became one', ['1', '2', '3', '4', '5', '6', '7', '8'], ['1', '2', '3', '6', '7', '8']],
];

for (const [name, between, moved] of BETWEEN) {
  test(`the id of a change is the same when ${name}`, () => {
    const file = (first, middle, last) => ({ 'a.txt': text([first, ...middle, last, ''].join('\n')) });
    const { before, after } = idsAroundRebase(file('one', between, 'two'), file('ONE', between, 'TWO'), file('one', moved, 'two'));

    assert.match(before, /^[0-9a-f]{40}$/);
    assert.equal(after, before);
  });
}

test('a change that is empty or cannot be read has no id', () => {
  assert.equal(idOf(KEEP, KEEP), null);
  assert.equal(patchIdOf(repo, '1'.repeat(40)), null);
});
