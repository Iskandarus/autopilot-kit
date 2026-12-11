import { TEMP } from '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from '../../resources/launch.mjs';
import { run, runAsync } from '../../shell.mjs';

const PRINT = 'process.stdout.write(JSON.stringify(process.argv.slice(1)))';
const TRICKY = ['a b', 'a && b', 'x?q=a%20b&per_page=100', 'HEAD^{tree}', 'say "hi"', ''];
const SHELL = fileURLToPath(new URL('../../shell.mjs', import.meta.url));
const SPAWNING = ['shell.mjs', 'process-tree/supervise.mjs', 'process-tree/start.mjs', 'resources/launch.mjs'].map((file) => fileURLToPath(new URL(`../../${file}`, import.meta.url)));
const onlyWindows = process.platform !== 'win32' && 'cmd and DEP0190 concern Windows only; TC-spawn-without-shell-01 and 02 stand in elsewhere';

function launchedOutput(command, args) {
  const child = launch(command, args, { stdio: ['ignore', 'pipe', 'inherit'] });
  let stdout = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', () => resolve(stdout));
  });
}

function assertPrinted(result, expected, how) {
  assert.equal(result.status, 0, `${how}: ${result.stderr}`);
  assert.equal(result.ok, true, how);
  assert.deepEqual(JSON.parse(result.stdout), expected, how);
}

test('TC-spawn-without-shell-04 every argument reaches the program unchanged through run, runAsync and the supervisor', async () => {
  const args = ['-e', PRINT, ...TRICKY];
  assertPrinted(run(process.execPath, args), TRICKY, 'run');
  assertPrinted(await runAsync(process.execPath, args), TRICKY, 'runAsync');
  assertPrinted(run(process.execPath, args, { endTree: true }), TRICKY, 'run with endTree');
  assertPrinted(await runAsync(process.execPath, args, { endTree: true }), TRICKY, 'runAsync with endTree');
});

test('TC-spawn-without-shell-04 a cmd shim in a folder with a space gets every argument unchanged', { skip: onlyWindows }, async () => {
  const folder = join(TEMP, 'a spaced (shim) folder');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'echo.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  writeFileSync(join(folder, 'echoargs.cmd'), '@node "%~dp0echo.js" %*\r\n');
  const shim = join(folder, 'echoargs.cmd');
  const args = TRICKY.filter((argument) => argument !== '');
  assertPrinted(run(shim, args), args, 'run');
  assertPrinted(await runAsync(shim, args), args, 'runAsync');
  assertPrinted(run(shim, args, { endTree: true }), args, 'run with endTree');
});

test('a lone quote in one argument does not let a later argument run as a command through a shim that hands its arguments on', { skip: onlyWindows }, async () => {
  const folder = join(TEMP, 'quote shim');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'echo.js'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)));\n');
  writeFileSync(join(folder, 'forward.cmd'), '@node "%~dp0echo.js" %*\r\n');
  const args = ['a"b', '& echo INJECTED', 'say "& echo INJECTED &"', ') & echo INJECTED & ('];
  const shim = join(folder, 'forward.cmd');
  const result = run(shim, args);
  assert.equal(result.stdout, JSON.stringify(args));
  assert.equal(await launchedOutput(shim, args), JSON.stringify(args));
});

test('TC-spawn-without-shell-05 run, runAsync and the supervisor start node under --throw-deprecation with no DEP0190', { skip: onlyWindows }, () => {
  const script = [
    `const { run, runAsync } = await import(${JSON.stringify(pathToFileURL(SHELL).href)});`,
    "const args = ['-e', 'process.exit(0)'];",
    "const results = [run('node', args), await runAsync('node', args), run('node', args, { endTree: true }), await runAsync('node', args, { endTree: true })];",
    'const failed = results.filter((result) => !result.ok);',
    'if (failed.length > 0) { process.stderr.write(JSON.stringify(failed)); process.exit(1); }',
  ].join('\n');
  const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --throw-deprecation`.trim() };
  const result = spawnSync(process.execPath, ['--throw-deprecation', '--input-type=module', '-e', script], { env, encoding: 'utf8', windowsHide: true });
  assert.equal(result.stderr.includes('DEP0190'), false, result.stderr);
  assert.equal(result.status, 0, result.stderr);
});

test('TC-spawn-without-shell-05 no spawn of the runner carries a shell option other than false', () => {
  for (const file of SPAWNING) {
    const shells = readFileSync(file, 'utf8').match(/\bshell\s*:\s*[^,}\s]+/g) ?? [];
    assert.deepEqual(shells.filter((option) => !/:\s*false$/.test(option)), [], file);
  }
});
