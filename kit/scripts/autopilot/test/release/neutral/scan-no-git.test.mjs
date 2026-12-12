import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { hasGit } from '../source/kit-repository.mjs';
import { WORD_LIST, scanNeutral } from './scan.mjs';
import { FORBIDDEN } from './words.mjs';

const [PROJECT] = FORBIDDEN.map(({ name }) => name);
const found = (hits) => hits.map(({ path, line, text }) => [path, line, text]);

function tree(files, { git = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'neutral-scan-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (git) execFileSync('git', ['init', '-q'], { cwd: root });
  return root;
}

test('TC-kit-suite-linux-03 a tree with no .git is walked under kit/ and reports the file, line and name, not the word list', () => {
  const root = tree({ 'kit/a.md': `one\ntwo\n${PROJECT}\n`, 'kit/sub/b.md': 'clean\n', [WORD_LIST]: `${PROJECT}\n`, 'outside.md': `${PROJECT}\n` });

  assert.deepEqual(found(scanNeutral(root)), [['kit/a.md', 3, PROJECT]]);
});

test('TC-kit-suite-linux-03 with a .git git lists the files, so an untracked file of kit/ is not scanned', () => {
  const root = tree({ 'kit/c.md': `${PROJECT}\n` }, { git: true });

  assert.deepEqual(scanNeutral(root), []);
});

test('TC-kit-suite-linux-03 hasGit is true for a .git folder and a .git file, false for none', () => {
  const folder = tree({ 'a/.git/HEAD': 'ref\n', 'b/.git': 'gitdir: elsewhere\n', 'c/x': '' });

  assert.deepEqual(['a', 'b', 'c'].map((name) => hasGit(join(folder, name))), [true, true, false]);
});
