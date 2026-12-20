import { runFolders, scratch } from './support.mjs';
import { readHistory, setup } from '../support.mjs';
import { command } from '../short/support.mjs';
import { cli } from '../../heavy/run/cli.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { envWithTemp, ownTempFolder } from '../../../own-temp/folder.mjs';
import { runQueued } from '../../../resources/run.mjs';

const reportScript = (out, exit, leave) => `const fs = require('node:fs'); const { join } = require('node:path');
const names = ['TEMP', 'TMP', 'TMPDIR'].map((name) => process.env[name]);
fs.writeFileSync(${JSON.stringify(out)}, JSON.stringify([...names, require('node:os').tmpdir()]));
${leave ? "fs.mkdirSync(join(names[0], 'made')); fs.writeFileSync(join(names[0], 'a.txt'), 'x');" : ''}
process.exit(${exit});`;

const ended = (dir) => readHistory(dir).filter((line) => line.event === 'ended').map((line) => line.outcome);

for (const exit of [0, 3]) {
  test(`TC-run-own-temp-01 a short run gets one new folder for TEMP, TMP, TMPDIR and tmpdir, answers ${exit}, names what the command left and removes the folder`, async () => {
    const out = join(scratch(), 'seen.json');
    const parts = setup({ clock: fakeClock({ stepped: true }) });
    const run = await command(['run', 'cpu', '--short', '--holder', 'T', '--', process.execPath, '-e', reportScript(out, exit, true)], parts);
    const seen = JSON.parse(readFileSync(out, 'utf8'));
    assert.equal(new Set(seen).size, 1);
    assert.equal(dirname(seen[0]), tmpdir());
    assert.ok(basename(seen[0]).startsWith('autopilot-run-'));
    assert.equal(existsSync(seen[0]), false);
    assert.equal(run.code, exit);
    const lines = run.err.split('\n').filter((line) => line.includes('left in its temp folder'));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /made/);
    assert.match(lines[0], /a\.txt/);
    assert.deepEqual(runFolders(), []);
    assert.deepEqual(ended(parts.dir), [exit === 0 ? 'done' : 'failed']);
  });
}

test('TC-run-own-temp-01 a command that left nothing prints no such line', async () => {
  const out = join(scratch(), 'seen.json');
  const parts = setup({ clock: fakeClock({ stepped: true }) });
  const run = await command(['run', 'cpu', '--short', '--holder', 'T', '--', process.execPath, '-e', reportScript(out, 0, false)], parts);
  assert.equal(run.code, 0);
  assert.equal(run.err, '');
  assert.deepEqual(runFolders(), []);
});

test('TC-run-own-temp-01 a command that removed its own temp folder leaves nothing to name', async () => {
  const parts = setup({ clock: fakeClock({ stepped: true }) });
  const script = "require('node:fs').rmSync(process.env.TEMP, { recursive: true })";
  const run = await command(['run', 'cpu', '--short', '--holder', 'T', '--', process.execPath, '-e', script], parts);
  assert.equal(run.code, 0, run.err);
  assert.equal(run.err, '');
  assert.deepEqual(runFolders(), []);
});

test('the temp names are replaced whatever their letter case on Windows and by their exact name elsewhere', () => {
  const base = { Temp: 'a', tmp: 'b', PATH: 'p' };
  const own = { TEMP: 'new', TMP: 'new', TMPDIR: 'new' };
  assert.deepEqual(envWithTemp(base, 'new', 'win32'), { PATH: 'p', ...own });
  assert.deepEqual(envWithTemp(base, 'new', 'linux'), { ...base, ...own });
});

test('TC-run-own-temp-05 a folder that cannot be removed is named once with its reason, the exit code stays and the place is released', async () => {
  const parts = setup({ clock: fakeClock({ stepped: true }) });
  const err = [];
  const busy = () => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }); };
  let folder;
  const tempFolder = (prefix, options) => {
    folder = ownTempFolder(prefix, { ...options, remove: busy });
    return folder;
  };
  try {
    const place = { resource: 'cpu', exclusive: false, short: true, holder: 'T', minutes: 3 };
    const code = await runQueued({ place, command: process.execPath, args: ['-e', 'process.exit(7)'], ownTemp: true }, { queue: parts.queue, err: (text) => err.push(text), tempFolder });
    assert.equal(code, 7);
    assert.equal(err.length, 1);
    assert.ok(err[0].includes(folder.path));
    assert.equal(err[0].split('EBUSY').length, 2);
    assert.deepEqual(ended(parts.dir), ['failed']);
  } finally {
    rmSync(folder.path, { recursive: true, force: true });
  }
});

test('TC-run-own-temp-07 a program that cannot be started gives the error of today, a failed place and no folder', async () => {
  const missing = Object.assign(new Error('spawn nothing ENOENT'), { code: 'ENOENT' });
  const reports = (child) => setImmediate(() => child.emit('error', missing));
  const launches = {
    reported: () => {
      const child = new EventEmitter();
      reports(child);
      return child;
    },
    thrown: () => { throw missing; },
  };
  for (const launch of Object.values(launches)) {
    const parts = setup({ clock: fakeClock({ stepped: true }) });
    const place = { resource: 'cpu', exclusive: false, short: true, holder: 'T', minutes: 3 };
    await assert.rejects(runQueued({ place, command: 'nothing', args: [], ownTemp: true }, { queue: parts.queue, launch, err: () => {} }), missing);
    assert.deepEqual(ended(parts.dir), ['failed']);
    assert.deepEqual(runFolders(), []);
  }
});

const caller = process.env.TEMP;
const tempOf = (env) => env[Object.keys(env).find((name) => name.toUpperCase() === 'TEMP')];
const isOwn = (value) => dirname(value) === tmpdir() && basename(value).startsWith('autopilot-run-');

const TABLE = [
  ['no flag', ['run', 'cpu', '--', 'node', 'x.mjs'], false],
  ['--shared', ['run', 'cpu', '--shared', '--', 'node', 'x.mjs'], false],
  ['--alone', ['run', 'cpu', '--alone', '--', 'node', 'x.mjs'], false],
  ['--short', ['run', 'cpu', '--short', '--', 'node', 'x.mjs'], true],
  ['--short --temp machine', ['run', 'cpu', '--short', '--temp', 'machine', '--', 'node', 'x.mjs'], false],
  ['--temp own', ['run', 'cpu', '--temp', 'own', '--', 'node', 'x.mjs'], true],
  ['--run of a check with ownTemp', ['run', 'cpu', '--run', 'node --test', '--cwd', 'D:/wt/task-7'], true],
  ['--run of a check without it', ['run', 'cpu', '--run', 'flutter test (app)', '--cwd', 'D:/wt/task-7'], false],
];

for (const [name, argv, own] of TABLE) {
  test(`TC-run-own-temp-06 ${name}: the command sees ${own ? 'its own' : "the caller's"} temp folder`, async () => {
    const envs = [];
    const launch = (program, args, options) => {
      envs.push(options.env);
      const child = new EventEmitter();
      child.pid = 4242;
      setImmediate(() => child.emit('exit', 0));
      return child;
    };
    const run = cli(argv, { deps: { launch } });
    assert.equal(await run.run(), 0, run.err.join('\n'));
    assert.equal(envs.length, 1);
    const seen = tempOf(envs[0]);
    assert.equal(isOwn(seen), own);
    if (!own) assert.equal(seen, caller);
    assert.equal(existsSync(seen) && own, false);
    assert.deepEqual(runFolders(), []);
  });
}

for (const [name, argv, reason] of [
  ['another word', ['run', 'cpu', '--temp', 'mine', '--', 'node', 'x.mjs'], '--temp is own or machine, not mine'],
  ['run cloud', ['run', 'cloud', '--temp', 'own', '--', 'node', 'x.mjs'], '--temp is not given with run cloud'],
]) {
  test(`TC-run-own-temp-06 --temp with ${name} exits 2 with the reason and joins nothing`, async () => {
    const run = cli(argv, { deps: { launch: () => { throw new Error('started'); } } });
    assert.equal(await run.run(), 2);
    assert.ok(run.err[0].endsWith(reason), run.err[0]);
    assert.equal(existsSync(run.dir), false);
  });
}
