import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { REMOTE, fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { readHistory, readState } from '../support.mjs';
import { runCloud, tempLeft, world } from './support.mjs';

afterEach(() => restoreRunner());

const REFUSED = [
  { name: 'no remote section', remote: null, words: ['pytest', '-q'], reason: 'this project has no cloud: autopilot.config.json has no remote section' },
  { name: 'runOn "local"', local: true, words: ['pytest', '-q'], reason: 'this project sends nothing to the cloud: checks.runOn is "local"' },
  { name: 'an absolute path', words: ['pytest', 'D:/x/a_test.py'], reason: 'the run cannot go to the cloud: D:/x/a_test.py is a path of this computer' },
  { name: 'a path that leaves the repository', words: ['pytest', '../../b'], reason: 'the run cannot go to the cloud: ../../b is outside the repository' },
  { name: 'powershell', words: ['powershell', '-Command', 'x'], reason: 'the run cannot go to the cloud: powershell runs only here' },
  { name: '--short', options: ['--short'], words: ['pytest'], reason: 'only cpu has short places, not cloud' },
  { name: '--alone', options: ['--alone'], words: ['pytest'], reason: 'only cpu has places that stand alone, not cloud' },
  { name: '--shared', options: ['--shared'], words: ['pytest'], reason: '--shared is not given with run cloud' },
  { name: '--exclusive', options: ['--exclusive'], words: ['pytest'], reason: '--exclusive is not given with run cloud' },
  { name: '--pid', options: ['--pid', '4242'], words: ['pytest'], reason: '--pid is not given with run cloud' },
];

for (const { name, remote = REMOTE, local = false, options = [], words, reason } of REFUSED) {
  test(`TC-run-in-the-cloud-03 ${name} is refused with exit 2 and its reason, with no aws call and no place`, async () => {
    const folders = world({ remote, project: local ? { checks: { ...sandboxConfig().checks, runOn: 'local' } } : {} });
    const fake = fakeAws();
    const dir = process.env.AUTOPILOT_RESOURCES_DIR;
    const placesBefore = readHistory(dir).length;

    const { code, stderr, startedHere } = await runCloud([...options, '--cwd', folders.api, '--', ...words]);

    assert.equal(code, 2);
    assert.deepEqual(stderr, [`resources run: ${reason}`]);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(startedHere, []);
    assert.deepEqual(readState(dir), []);
    assert.equal(readHistory(dir).length, placesBefore);
    assert.deepEqual(tempLeft(), []);
  });
}

for (const [words, refused] of [
  [['cmd', '/c', 'dir'], 'cmd runs only here'],
  [['PWSH.EXE', '-File', 'a.ps1'], 'pwsh runs only here'],
  [['pytest', '/etc/passwd'], '/etc/passwd is a path of this computer'],
  [['pytest', '--rootdir=C:\\work'], '--rootdir=C:\\work is a path of this computer'],
  [['pytest', '~/tests'], '~/tests is a path of this computer'],
  [['pytest', 'tests/../../../c'], 'tests/../../../c is outside the repository'],
]) {
  test(`TC-run-in-the-cloud-03 ${words.join(' ')} is refused: ${refused}`, async () => {
    const { api } = world();
    const fake = fakeAws();

    const { code, stderr } = await runCloud(['--cwd', api, '--', ...words]);

    assert.deepEqual([code, stderr], [2, [`resources run: the run cannot go to the cloud: ${refused}`]]);
    assert.deepEqual(fake.calls, []);
  });
}

test('TC-run-in-the-cloud-03 a path that climbs only inside the repository goes', async () => {
  const { api } = world();
  const fake = fakeAws();

  const { code } = await runCloud(['--cwd', api, '--', 'pytest', '../api/new_test.py']);

  assert.equal(code, 0);
  assert.equal(fake.of('ecs run-task').length, 1);
});
