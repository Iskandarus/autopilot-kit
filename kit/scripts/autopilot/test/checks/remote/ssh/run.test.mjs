import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { finishedRuns, runCloud, world } from '../../../resources/in-cloud/support.mjs';
import { readState } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { probeProject, restoreWorld } from '../entrypoint/support.mjs';
import { restoreRunner, runStep, tempLeft, twoCommits, untar } from '../support.mjs';
import { CONTAINER, SERVER, SERVER_PLACE, exited, fakeSsh, ranHere, running, useServer } from './support.mjs';

let previous = null;

afterEach(() => {
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
  restoreWorld();
});

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const OPTIONS = ['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ConnectTimeout=10', 'ServerAliveInterval=10', 'ServerAliveCountMax=3', 'ForwardAgent=no', 'ClearAllForwardings=yes'].flatMap((option) => ['-o', option]);

/** The step on the stand-in server on commit `a`: its line, its log, the calls and the places held while the container started. */
async function ranOn(script = {}) {
  previous = useServer();
  const { root, a } = twoCommits();
  const clock = fakeClock();
  let held = [];
  const fake = fakeSsh({ clock, script, onCall: ({ op }) => {
    if (op === 'look') held = readState(dir);
  } });
  const { code, json } = await runStep(['pytest -q', a], { root, clock });
  return { a, code, json, fake, held, log: readFileSync(json.log, 'utf8') };
}

test('TC-ssh-server-01 a check that passes is one copy, one start, two looks 10 s apart and one end', async () => {
  const { a, code, json, fake, held, log } = await ranOn();

  assert.deepEqual(fake.ops(), ['copy', 'start', 'look', 'look', 'end']);
  const [copy, start, first, second, end] = fake.calls;
  assert.equal(second.at - first.at, 10 * 1000);
  const { name } = copy;
  assert.match(name, CONTAINER);
  assert.deepEqual([copy.command, copy.args], ['scp', [...OPTIONS, '-r', `.autopilot-run-${name}`, 'build-box:']]);
  for (const [call, word] of [[start, 'start'], [first, 'look'], [second, 'look'], [end, 'end']]) {
    assert.deepEqual([call.command, call.args], ['ssh', ['-T', ...OPTIONS, 'build-box', 'sh', `.autopilot-run-${name}/server.sh`, word]]);
    assert.match(call.args.slice(call.args.indexOf('sh')).join(' '), /^[A-Za-z0-9./ -]+$/);
  }
  assert.deepEqual([code, json.result, json.exitCode, json.capacity, json.commit, json.seconds], [0, 'pass', 0, 'ssh', a, 20]);
  assert.equal(finishedRuns().at(-1).containerMs, 180000);
  assert.deepEqual(held.map(({ resource, vcpu, capacity, cloudTask }) => [resource, vcpu, capacity, cloudTask]), [[SERVER_PLACE, 8, 8, name]]);
  assert.equal(untar(readFileSync(join(fake.folder(name), 'commit.tar.gz'))).get('api/app.py'), 'A');
  assert.equal(log, '$ pytest -q\n12 passed\n=> pytest -q passed\n\n');
  assert.deepEqual([readState(dir), tempLeft()], [[], []]);
});

test('TC-ssh-server-01 a container that exited with 1 fails with 1', async () => {
  const { code, json, fake, log } = await ranOn({ look: [running, exited(1, { log: '1 failed\n' })] });

  assert.deepEqual([code, json.result, json.exitCode, json.capacity], [1, 'fail', 1, 'ssh']);
  assert.deepEqual(fake.ops(), ['copy', 'start', 'look', 'look', 'end']);
  assert.match(log, /1 failed\n=> pytest -q failed with 1\n\n$/);
});

const PRINT = ['node', '-e', "process.stdout.write(require('node:fs').readFileSync('app.py', 'utf8') + ' ' + process.env.AUTOPILOT_ARCHIVE_URL + ' ' + process.env.AUTOPILOT_COMMIT + '\\n')"];

/** A look that runs the sent container with node of this computer and answers with what it left. */
const ranContainer = async (call, fake) => {
  const { code, log } = await ranHere(fake.folder(call.name));
  return exited(code, { log })(call);
};

test('TC-ssh-server-01 the words of the container print the file of the commit, and the command sees no URL of the archive', async () => {
  const { root, commit } = probeProject(PRINT, { folder: 'api', remote: SERVER });
  fakeSsh({ script: { look: [ranContainer] } });

  const { json } = await runStep(['probe', commit], { root });

  assert.equal(json.result, 'pass', json.reason);
  assert.equal(readFileSync(json.log, 'utf8'), `$ ${PRINT.join(' ')}\nA undefined ${commit}\n=> probe passed\n\n`);
});

test('TC-ssh-server-01 the words of the container keep the exit code of the command', async () => {
  const { root, commit } = probeProject(['node', '-e', 'process.exit(3)'], { remote: SERVER });
  fakeSsh({ script: { look: [ranContainer] } });

  const { json } = await runStep(['probe', commit], { root });

  assert.deepEqual([json.result, json.exitCode], ['fail', 3]);
});

test('TC-ssh-server-01 --out brings a file back byte for byte', async () => {
  const { api } = world({ remote: SERVER });
  fakeSsh({ script: { look: [ranContainer] } });

  const ran = await runCloud(['--cwd', api, '--out', 'out.bin', '--', 'node', '-e', "require('fs').writeFileSync('out.bin', Buffer.from([0, 13, 10, 255, 39, 10]))"]);

  assert.equal(ran.code, 0, ran.stderr.join('\n'));
  assert.deepEqual([...readFileSync(join(api, 'out.bin'))], [0, 13, 10, 255, 39, 10]);
  assert.match(ran.last, /^resources run: passed in the cloud \(\d+ s on ssh, log /);
  assert.ok(!ran.stdout.includes('autopilot-output-'), ran.stdout);
});

test('an image with no entrypoint gives no verdict', async () => {
  previous = useServer();
  const { root, a } = twoCommits();
  const wrapper = readFileSync(new URL('../../../../checks/remote/wrappers/local-archive.mjs', import.meta.url), 'utf8');
  const { status, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', wrapper, '--', '/opt/none/entrypoint.mjs', 'x.tar.gz', 'pytest'], { encoding: 'utf8', windowsHide: true });
  fakeSsh({ script: { look: [exited(status, { log: stderr })] } });

  const { json } = await runStep(['pytest -q', a], { root });

  assert.deepEqual([status, json.result, json.reason], [125, 'refused', 'autopilot-entrypoint: the image holds no /opt/none/entrypoint.mjs']);
});
