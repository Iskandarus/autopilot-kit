import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { findExecutable } from '../../../process-tree/executable.mjs';
import { startPlan } from '../../../process-tree/start.mjs';

function inFolder(body) {
  const folder = mkdtempSync(join(tmpdir(), 'executable-'));
  try {
    body(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function touch(folder, ...names) {
  for (const name of names) writeFileSync(join(folder, name), '');
}

test('findExecutable finds the exe of a command and leaves shims and unknown names to the shell', () => {
  inFolder((folder) => {
    touch(folder, 'tool.exe', 'shim.cmd');
    const env = { Path: folder };

    assert.equal(findExecutable('tool', { env, cwd: tmpdir() }), join(folder, 'tool.exe'));
    assert.equal(findExecutable('tool.exe', { env: {}, cwd: folder }), join(folder, 'tool.exe'));
    assert.equal(findExecutable('shim', { env, cwd: tmpdir() }), null);
    assert.equal(findExecutable('missing', { env, cwd: tmpdir() }), null);
  });
});

test('findExecutable gives the shell a cmd file earlier in PATH that a later exe would hide', () => {
  inFolder((folder) => {
    const first = join(folder, 'first');
    const second = join(folder, 'second');
    mkdirSync(first);
    mkdirSync(second);
    touch(first, 'x.cmd');
    touch(second, 'x.exe');
    const env = { PATH: [first, second].join(delimiter), PATHEXT: '.com;.exe;.bat;.cmd' };

    assert.equal(findExecutable('x', { env, cwd: folder }), null);
  });
});

test('findExecutable takes the extensions of PATHEXT in order inside one folder', () => {
  inFolder((folder) => {
    touch(folder, 'y.exe', 'y.bat');

    assert.equal(findExecutable('y', { env: { PATHEXT: '.exe;.bat' }, cwd: folder }), join(folder, 'y.exe'));
    assert.equal(findExecutable('y', { env: { PATHEXT: '.bat;.exe' }, cwd: folder }), null);
    assert.equal(findExecutable('y', { env: {}, cwd: folder }), join(folder, 'y.exe'));
  });
});

test('findExecutable looks in the working folder before PATH', () => {
  inFolder((folder) => {
    const later = join(folder, 'later');
    mkdirSync(later);
    touch(folder, 'z.bat');
    touch(later, 'z.exe');

    assert.equal(findExecutable('z', { env: { PATH: later }, cwd: folder }), null);
  });
});

test('an argument cmd would read differently still starts the exe directly with no shell', () => {
  inFolder((folder) => {
    touch(folder, 'tool.exe');
    const env = { PATH: '' };

    assert.equal(findExecutable('tool', { env, cwd: folder }), join(folder, 'tool.exe'));
    for (const arg of ['plain', '--flag=1', 'with space', 'a&b', 'a|b', 'a<b', 'a>b', 'a^b', '%PATH%', 'say "hi"', '']) {
      assert.deepEqual(startPlan('tool', [arg], { env, cwd: folder, platform: 'win32' }), { file: join(folder, 'tool.exe'), args: [arg], options: {} }, JSON.stringify(arg));
    }
  });
});

test('findExecutable takes a command with a backslash as a path and does not search PATH for it', { skip: process.platform !== 'win32' && 'a backslash separates a path only on Windows' }, () => {
  inFolder((folder) => {
    mkdirSync(join(folder, 'sub'));
    touch(join(folder, 'sub'), 'tool.exe');

    assert.equal(findExecutable('sub\\tool', { env: { PATH: '' }, cwd: folder }), join(folder, 'sub\\tool.exe'));
    assert.equal(findExecutable('sub\\tool', { env: { PATH: folder }, cwd: join(folder, 'sub') }), null);
  });
});
