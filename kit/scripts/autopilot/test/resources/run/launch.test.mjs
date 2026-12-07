import { queueFolder } from '../support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { launch } from '../../../resources/launch.mjs';

const TRICKY = ['a b', 'say "hi"', '(p)', 'a&b', 'x|y<z>', 'semi;colon', ''];

function exitOf(child) {
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => resolve(code));
  });
}

test('a program on the PATH gets its arguments unchanged with no shell between', async () => {
  const folder = queueFolder();
  const code = await exitOf(launch('node', ['-e', "require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(1)))", ...TRICKY], { cwd: folder, stdio: 'ignore' }));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'args.json'), 'utf8')), TRICKY);
});

test('a batch file on Windows in a folder with a space gets its arguments unchanged through cmd', { skip: process.platform !== 'win32' && 'batch files run only on Windows' }, async () => {
  const folder = join(queueFolder(), 'a (spaced) folder');
  mkdirSync(folder);
  writeFileSync(join(folder, 'echo.js'), "require('node:fs').writeFileSync('args.json', JSON.stringify(process.argv.slice(2)));\n");
  writeFileSync(join(folder, 'echoargs.cmd'), '@node "%~dp0echo.js" %*\r\n');
  const code = await exitOf(launch(join(folder, 'echoargs.cmd'), TRICKY, { cwd: folder, stdio: 'ignore' }));
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'args.json'), 'utf8')), TRICKY);
});

test('a batch file named without its extension is found in the working folder and run with its exit code', { skip: process.platform !== 'win32' && 'batch files run only on Windows' }, async () => {
  const folder = queueFolder();
  writeFileSync(join(folder, 'seven.cmd'), '@exit /b 7\r\n');
  const code = await exitOf(launch('seven', [], { cwd: folder, stdio: 'ignore' }));
  assert.equal(code, 7);
});
