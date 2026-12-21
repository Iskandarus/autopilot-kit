import { OPEN_TAIL, TEMP, ask, denialReason, project } from './support.mjs';
import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = project();
symlinkSync(join(root, 'kit'), join(root, '.scratch', 'link'), process.platform === 'win32' ? 'junction' : 'dir');

const FILE_TOOLS = [
  ['Write', 'file_path'],
  ['Edit', 'file_path'],
  ['MultiEdit', 'file_path'],
  ['NotebookEdit', 'notebook_path'],
];

const call = (tool, key, path, options) => ask(root, tool, { [key]: path, content: 'x', old_string: 'a', new_string: 'b', new_source: 'x' }, options);

for (const [tool, key] of FILE_TOOLS) {
  test(`TC-read-only-guard-01 ${tool} to kit/a.mjs is denied naming the open folders, and with none open naming that`, () => {
    for (const path of [join(root, 'kit', 'a.mjs'), 'kit/a.mjs']) {
      assert.equal(denialReason(call(tool, key, path)), `Read-only: ${tool} to kit/a.mjs is refused. ${OPEN_TAIL}`);
      assert.equal(denialReason(call(tool, key, path, { allow: [] })), `Read-only: ${tool} to kit/a.mjs is refused. No folder is open to writes.`);
    }
  });

  test(`TC-read-only-guard-01 ${tool} under .scratch/ is allowed, new folders included`, () => {
    for (const path of ['.scratch/report.md', '.scratch/new/deep.md', join(root, '.scratch', 'report.md')]) assert.equal(call(tool, key, path), '', path);
  });

  test(`TC-read-only-guard-01 ${tool} to a look-alike, a climb out or a link out of .scratch is denied`, () => {
    for (const path of ['.scratch-old/a', '.scratch/../kit/a.mjs', '.scratch/link/a.mjs', join(root, '.scratch', 'link', 'a.mjs'), join(TEMP, 'outside.md')]) {
      assert.match(denialReason(call(tool, key, path)), new RegExp(`^Read-only: ${tool} to .* is refused\\. ${OPEN_TAIL.replace(/\./g, '\\.')}$`), path);
    }
  });
}

test('TC-read-only-guard-01 Read, Grep and Glob are allowed anywhere', () => {
  assert.equal(ask(root, 'Read', { file_path: join(root, 'kit', 'a.mjs') }), '');
  assert.equal(ask(root, 'Grep', { pattern: 'x', path: 'kit' }), '');
  assert.equal(ask(root, 'Glob', { pattern: 'kit/**' }), '');
});

const windowsRoot = process.platform === 'win32' ? root : 'D:\\kit test\\pro ject';
const gitBashForm = (path) => `/${path[0].toLowerCase()}${path.slice(2).replace(/\\/g, '/')}`;

test('TC-read-only-guard-01 on win32 another case of the open folder and the Git Bash form /d/... of an open path are allowed', () => {
  const options = { platform: 'win32', cwd: windowsRoot };
  const windowsAsk = (path) => ask(windowsRoot, 'Write', { file_path: path, content: 'x' }, options);

  assert.equal(windowsAsk('.SCRATCH\\a.md'), '');
  assert.equal(windowsAsk(gitBashForm(`${windowsRoot}\\.scratch\\a.md`)), '');
  assert.equal(denialReason(windowsAsk(gitBashForm(`${windowsRoot}\\kit\\a.mjs`))), `Read-only: Write to kit/a.mjs is refused. ${OPEN_TAIL}`);
  assert.equal(denialReason(windowsAsk('.scratch-old\\a')), `Read-only: Write to .scratch-old/a is refused. ${OPEN_TAIL}`);
});

test('TC-read-only-guard-01 on win32 a drive-relative path such as C:kit\\a counts as outside', () => {
  const scratch = `${windowsRoot}\\.scratch`;
  const other = windowsRoot[0].toUpperCase() === 'Q' ? 'R' : 'Q';
  for (const path of [`${other}:a.md`, `${windowsRoot[0]}:a.md`, 'C:kit\\a']) {
    const reason = denialReason(ask(windowsRoot, 'Write', { file_path: path, content: 'x' }, { platform: 'win32', cwd: scratch }));
    assert.equal(reason, `Read-only: Write to ${path} is refused. ${OPEN_TAIL}`);
  }
});
