import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { REMOTE, fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { runCloud, tempLeft } from '../in-cloud/support.mjs';
import { children, finishedIn, fresh, runHere } from '../local-limit/support.mjs';
import { readHistory, readState } from '../support.mjs';
import { checkIgnoreCalls, unsentWorld } from './support.mjs';

let caught = null;
afterEach(() => {
  caught?.restore();
  caught = null;
  restoreRunner();
});

const IGNORED = 'is a file git ignores, which is not sent';
const SECRET = 'is a file of secretFiles, which is not sent';
const STAYS = 'the run stays here with no limit';
const secretFiles = ['.env', 'keys/*.sh'];

const REFUSED = [
  ['bash .scratch/an.sh', '.scratch/an.sh'],
  ['./.scratch/an.sh', './.scratch/an.sh'],
  ['bash -o pipefail .scratch/an.sh', '.scratch/an.sh'],
  ['python3 build/gen.py', 'build/gen.py'],
  ['dart run .scratch/x.dart', '.scratch/x.dart'],
  ['node --env-file=.scratch/e.env tools/gen.mjs', '--env-file=.scratch/e.env'],
  ['tsx --env-file=.scratch/e.env tools/gen.ts', '--env-file=.scratch/e.env'],
  ['node --test api/a.test.mjs .scratch/b.test.mjs', '.scratch/b.test.mjs'],
  ['bash an.sh', 'an.sh', { cwd: '.scratch' }],
  ['bash .scratch/an.sh', '.scratch/an.sh', { options: ['--why', 'x'] }],
];

for (const [line, named, { cwd = '.', options = [] } = {}] of REFUSED) {
  test(`TC-ignored-script-stays-here-01 ${[...options, line].join(' ')} from ${cwd} is refused, with no aws call and no place`, async () => {
    const { root } = unsentWorld();
    const fake = fakeAws();
    const dir = process.env.AUTOPILOT_RESOURCES_DIR;
    const before = readHistory(dir).length;

    const { code, stderr } = await runCloud(['--cwd', join(root, cwd), ...options, '--', ...line.split(' ')]);

    assert.deepEqual([code, stderr], [2, [`resources run: the run cannot go to the cloud: ${named} ${IGNORED}`]]);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(readState(dir), []);
    assert.equal(readHistory(dir).length, before);
    assert.deepEqual(tempLeft(), []);
  });
}

const SENT = [
  { words: ['bash', 'tools/new.sh'], asked: 1 },
  { words: ['bash', 'build/kept.sh'], asked: 1 },
  { words: ['node', 'tools/gen.mjs', 'build/out.bin'], asked: 1 },
  { words: ['node', '--no-warnings', 'tools/gen.mjs', 'build/out.bin'], asked: 1 },
  { words: ['node', '--test', '--test-reporter-destination', 'build/out.bin', 'api/a.test.mjs'], asked: 1 },
  { words: ['bash', '.scratch/none.sh'], asked: 0 },
  { words: ['bash', '-c', 'bash .scratch/an.sh'], asked: 0 },
  { words: ['bash', '.scratch/an.sh'], asked: 1, status: 128 },
];

for (const { words, asked, status } of SENT) {
  test(`TC-ignored-script-stays-here-02 ${words.join(' ')}${status ? ` with git exiting ${status}` : ''} goes to the cloud`, async () => {
    const { root } = unsentWorld();
    const fake = fakeAws();
    caught = checkIgnoreCalls({ status });

    const { code, stderr } = await runCloud(['--cwd', root, '--', ...words]);

    assert.equal(code, 0, stderr.join('\n'));
    assert.equal(fake.of('ecs run-task').length, 1);
    assert.equal(stderr.filter((text) => text.includes('not sent')).length, 0);
    assert.equal(caught.calls.length, asked);
  });
}

const SECRETS = [
  [['bash', 'keys/a.sh'], 'keys/a.sh'],
  [['bash', 'KEYS/A.SH'], 'KEYS/A.SH'],
  [['node', '--env-file=.env', 'tools/gen.mjs'], '--env-file=.env'],
];

for (const [words, named] of SECRETS) {
  test(`TC-ignored-script-stays-here-05 ${words.join(' ')} is refused in the cloud and stays here with the mark`, async (t) => {
    const { root } = unsentWorld({ project: { secretFiles } });
    if (named === 'KEYS/A.SH' && !existsSync(join(root, named))) return t.skip('the file system tells the letter cases apart');
    const fake = fakeAws();
    caught = checkIgnoreCalls();
    const { clock, dir } = fresh();

    const cloud = await runCloud(['--cwd', root, '--', ...words]);
    const here = await runHere(['--', ...words], { cwd: root, clock, dir, kids: children(clock, [{ pid: 501, exitAt: 1000, code: 0 }]) });

    assert.deepEqual([cloud.code, cloud.stderr], [2, [`resources run: the run cannot go to the cloud: ${named} ${SECRET}`]]);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual([here.code, here.err], [0, [`resources run: the run cannot go to the cloud: ${named} ${SECRET}; ${STAYS}`]]);
    assert.deepEqual(finishedIn(dir).map(({ unsent }) => unsent), [true]);
    assert.deepEqual(caught.calls, []);
    return undefined;
  });
}

test('TC-ignored-script-stays-here-05 a file of secretFiles is refused with --why though remote.before is set', async () => {
  const { root } = unsentWorld({ remote: { ...REMOTE, before: [['npm', 'ci']] }, project: { secretFiles } });
  const fake = fakeAws();

  const { code, stderr } = await runCloud(['--cwd', root, '--why', 'a step brings it', '--', 'bash', 'keys/a.sh']);

  assert.deepEqual([code, stderr], [2, [`resources run: the run cannot go to the cloud: keys/a.sh ${SECRET}`]]);
  assert.deepEqual(fake.calls, []);
});
