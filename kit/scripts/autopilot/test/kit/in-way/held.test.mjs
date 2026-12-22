import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { changedPaths, heldByGit } from '../../../kit/in-way/held.mjs';
import { run, sampleProject } from '../support.mjs';

const answers = [
  { name: 'a file renamed in the index', entries: ['R  new.md', 'Rules.md', ' M gates.mjs'], paths: ['new.md', 'Rules.md', 'gates.mjs'] },
  { name: 'a file renamed in the work tree', entries: [' R new.md', 'Rules.md', ' M gates.mjs'], paths: ['new.md', 'Rules.md', 'gates.mjs'] },
  { name: 'a file renamed in the index and removed from the work tree', entries: ['RD new.md', 'Credits.md', ' M gates.mjs'], paths: ['new.md', 'Credits.md', 'gates.mjs'] },
  { name: 'a file copied in the index', entries: ['C  new.md', 'Credits.md', ' M gates.mjs'], paths: ['new.md', 'Credits.md', 'gates.mjs'] },
  { name: 'a file copied in the work tree', entries: [' C new.md', 'Credits.md', ' M gates.mjs'], paths: ['new.md', 'Credits.md', 'gates.mjs'] },
  { name: 'unmerged files', entries: ['UU a.md', 'AA b.md', 'DU c.md', ' M gates.mjs'], paths: ['a.md', 'b.md', 'c.md', 'gates.mjs'] },
  { name: 'names with spaces, a line break and the look of an entry', entries: [' M  a b.md', '?? a\nR b.md', ' R R  c.md', ' M d.md', ' M gates.mjs'], paths: [' a b.md', 'a\nR b.md', 'R  c.md', ' M d.md', 'gates.mjs'] },
];

for (const { name, entries, paths } of answers) {
  test(`the answer of git status names every changed path: ${name}`, () => {
    assert.deepEqual(changedPaths(Buffer.from(entries.map((entry) => `${entry}\0`).join(''))), paths);
  });
}

test('in a project at a subfolder of its git root git holds a committed file and not an edited one', () => {
  const root = sampleProject({ 'app/a file.mjs': 'one\n', 'app/edited.mjs': 'one\n' });
  appendFileSync(join(root, 'app/edited.mjs'), 'two\n');

  const isHeld = heldByGit(join(root, 'app'));

  assert.equal(isHeld('a file.mjs', Buffer.from('one\n')), true);
  assert.equal(isHeld('edited.mjs', Buffer.from('one\ntwo\n')), false);
});

test('git holds nothing for bytes the commit does not give back, a path it cannot read or a repository it cannot open', () => {
  const root = sampleProject({ 'a.mjs': 'one\n' });
  const staged = sampleProject();
  writeFileSync(join(staged, 'a.mjs'), 'one\n');
  run(['add', 'a.mjs'], staged);

  assert.equal(heldByGit(root)('a.mjs', Buffer.from('one\n')), true);
  assert.equal(heldByGit(root)('a.mjs', Buffer.from('two\n')), false);
  assert.equal(heldByGit(staged)('a.mjs', Buffer.from('one\n')), false);
  assert.equal(heldByGit(join(root, '.git'))('a.mjs', Buffer.from('one\n')), false);
});

test('a file whose required filter fails is not held, and the committed files asked with it are', () => {
  const root = sampleProject({ '.gitattributes': 'filtered.mjs filter=failing\n', 'a.mjs': 'one\n', 'filtered.mjs': 'one\n', 'z.mjs': 'one\r\n' });
  for (const [key, value] of [['clean', 'cat'], ['smudge', 'false'], ['required', 'true']]) run(['config', `filter.failing.${key}`, value], root);
  const paths = ['a.mjs', 'filtered.mjs', 'z.mjs'];

  const isHeld = heldByGit(root, paths);

  assert.deepEqual(paths.map((path) => isHeld(path, Buffer.from('one\n'))), [true, false, true]);
  assert.equal(isHeld('a.mjs', Buffer.from('two\n')), false);
});
