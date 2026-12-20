import { TEMP } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import '../../../../checks/remote/providers.mjs';
import { lengthFault, startFault } from '../../../../checks/remote/providers/command/start.mjs';
import { runAsync } from '../../../../shell.mjs';
import { writeFiles } from '../../../config/support.mjs';
import { runCloud, world } from '../../../resources/in-cloud/support.mjs';
import { fakeAws, git } from '../support.mjs';
import { COMMAND, SCRIPT, ended, exampleScript, probed, restoreWorld, watchScript } from './support.mjs';

afterEach(restoreWorld);

const BYTES = [0x00, 0xff, 0x0d, 0x0a];
const node = (script) => ['node', '-e', script];

test('TC-own-cloud-script-05 run cloud brings the bytes of an output back through the script', async () => {
  const aws = fakeAws();
  const { root, api } = world({ remote: COMMAND });
  writeFiles(root, { [SCRIPT]: exampleScript(), 'api/gen.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync('out.bin', Buffer.from([${BYTES}]));\n` });

  const ran = await runCloud(['--cwd', api, '--out', 'out.bin', '--', 'node', 'gen.mjs']);

  assert.equal(ran.code, 0, `${ran.stdout}${ran.stderr.join('\n')}`);
  assert.deepEqual([...readFileSync(join(api, 'out.bin'))], BYTES);
  assert.match(ran.last, /^resources run: passed in the cloud \(\d+ s on command, log /);
  assert.equal(ran.stdout, '$ node gen.mjs\n');
  assert.deepEqual(aws.calls, []);
});

test('TC-own-cloud-script-05 a step before the check that ends with 2 is refused and the check never starts', async () => {
  const { json, log } = await probed({ run: node("console.log('the check ran')"), remote: { ...COMMAND, before: [node('process.exitCode = 2')] } });

  assert.deepEqual([json.result, json.reason], ['refused', 'autopilot-entrypoint: the step "node" before the check ended with 2']);
  assert.doesNotMatch(log, /^the check ran/m);
});

test('TC-own-cloud-script-05 a check with ownTemp that leaves a folder and ends with 0 fails with 1', async () => {
  const leaking = "require('node:fs').mkdirSync(require('node:path').join(require('node:os').tmpdir(), 'leak-abc'))";
  const { json, log, calls } = await probed({ run: node(leaking), check: { ownTemp: true } });

  assert.deepEqual([json.result, json.exitCode], ['fail', 1], log);
  assert.match(log, /left in its temp folder: leak-abc\n/);
  assert.equal(calls.length, 2);
});

test('TC-own-cloud-script-05 neither the command, with ownTemp or without, nor a step before it gets the mark', async () => {
  const printing = node("console.log('mark', process.env.AUTOPILOT_PROOF_MARK)");
  for (const ownTemp of [false, true]) {
    const { json, log } = await probed({ run: printing, check: { ownTemp }, remote: { ...COMMAND, before: [printing] } });

    assert.equal(json.result, 'pass', log);
    assert.deepEqual(log.match(/^mark .*$/gm), ['mark undefined', 'mark undefined'], log);
  }
});

test('run cloud in a worktree starts the script of the main folder', async (t) => {
  fakeAws();
  const { root } = world({ remote: COMMAND });
  const worktree = join(root, '..', 'task');
  git(root, 'worktree', 'add', '-q', worktree, '-b', 'task');
  const { calls, unwrap } = watchScript({ run: () => ended(0) });
  t.after(unwrap);

  await runCloud(['--cwd', join(worktree, 'api'), '--', 'pytest', '-q']);

  assert.deepEqual(calls.map(({ cwd }) => resolve(cwd)), [resolve(root), resolve(root)]);
});

test('a program the machine lacks fails a check with 127 and gives run cloud no verdict', async () => {
  const missing = 'no-such-program-of-the-kit';
  const { json } = await probed({ run: [missing] });
  assert.deepEqual([json.result, json.exitCode], ['fail', 127]);
  restoreWorld();

  fakeAws();
  const { root, api } = world({ remote: COMMAND });
  writeFiles(root, { [SCRIPT]: exampleScript() });
  const ran = await runCloud(['--cwd', api, '--', missing]);
  assert.ok(ran.last.startsWith(`resources run: no verdict of the cloud: the image could not start "${missing}"`), ran.last);
});

test('TC-own-cloud-script-05 a program the machine lacks gives run cloud no verdict through a script that prints stdout and then stderr', async () => {
  fakeAws();
  const { root, api } = world({ remote: COMMAND });
  const streaming = "env: containerEnvironment(), stdio: 'inherit' });";
  const capturing = exampleScript().replace(streaming, "env: containerEnvironment(), encoding: 'utf8' });\n  process.stdout.write(ran.stdout + ran.stderr);");
  assert.ok(capturing.includes('ran.stdout + ran.stderr'));
  writeFiles(root, { [SCRIPT]: capturing });

  const ran = await runCloud(['--cwd', api, '--', 'nope-nothing']);

  assert.equal(ran.code, 125, ran.last);
  assert.ok(ran.last.startsWith('resources run: no verdict of the cloud: the image could not start "nope-nothing"'), ran.last);
});

test('on Windows a script that starts with no program file is refused before anything starts', () => {
  const cwd = mkdtempSync(join(TEMP, 'shim-'));
  writeFiles(cwd, { 'cloud.cmd': '@exit /b 0\r\n', 'cloud.exe': '' });
  const fault = (program, platform) => startFault([program], ['-e', 'one\ntwo'], { cwd, env: { PATH: cwd, PATHEXT: '.EXE;.CMD' }, platform });

  for (const program of ['cloud.cmd', 'nope']) {
    assert.equal(fault(program, 'win32'), `the script could not be started: ${program} is no program file (.exe) found on this computer, and cmd cannot pass the command of a check on`);
    assert.equal(fault(program, 'linux'), null);
  }
  assert.equal(fault('cloud.exe', 'win32'), null);
});

test('the longest command the length check lets through starts on this computer, and the platforms have limits of their own', async () => {
  const command = (quotes) => ['node', '-e', `/*${'"'.repeat(quotes)}*/`];
  let [fits, tooMany] = [0, 200000];
  while (tooMany - fits > 1) {
    const middle = Math.floor((fits + tooMany) / 2);
    if (lengthFault(command(middle)) === null) fits = middle;
    else tooMany = middle;
  }
  const [program, ...words] = command(fits);

  const result = await runAsync(program, words, { endTree: true, once: true, timeoutMs: 60000 });

  assert.deepEqual([result.status, result.stderr], [0, '']);
  const long = ['node', '-e', 'x'.repeat(40000)];
  assert.match(lengthFault(long, { platform: 'win32' }), /more than the 31742 this computer/);
  assert.equal(lengthFault(long, { platform: 'linux' }), null);
});
