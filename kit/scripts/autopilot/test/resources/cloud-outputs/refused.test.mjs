import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { main } from '../../../resources/resources.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { runCloud, world } from '../in-cloud/support.mjs';
import { readHistory } from '../support.mjs';
import { runOut, textAt } from './support.mjs';

afterEach(() => restoreRunner());

const ELEVEN = Array.from({ length: 11 }, (_, index) => `${index}.json`);

const AGREED = [
  { outs: ['C:/x.json'], reason: 'the output C:/x.json is a path of this computer' },
  { outs: ['/etc/x'], reason: 'the output /etc/x is a path of this computer' },
  { outs: ['~/x'], reason: 'the output ~/x is a path of this computer' },
  { outs: ['../../x.json'], reason: 'the output ../../x.json is outside the repository' },
  { outs: ['../.git/config'], reason: 'the output ../.git/config is inside .git' },
  { outs: ELEVEN, reason: 'at most 10 outputs' },
];

const ALSO = [
  { outs: ['..\\.GIT\\hooks\\pre-commit'], reason: 'is inside .git' },
  { outs: ['../.git./config'], reason: 'is inside .git' },
  { outs: ['../git~1/config'], reason: 'is inside .git' },
  { outs: ['sub/.git'], reason: 'is inside .git' },
  { outs: ['C:x.json'], reason: 'is a path of this computer' },
  { outs: ['\\\\host\\share\\x'], reason: 'is a path of this computer' },
  { outs: ['../../sandbox/api/x.json'], reason: 'is outside the repository' },
  { outs: ['x.json:stream'], reason: 'holds a character a file name cannot' },
  { outs: ['boards/*.json'], reason: 'holds a character a file name cannot' },
  { outs: ['boards./x.json'], reason: 'has a name that ends with a dot or a space' },
  { outs: ['nul'], reason: 'names a device of Windows' },
  { outs: ['boards/'], reason: 'names no file' },
  { outs: [''], reason: 'names no file' },
  { outs: ['..'], reason: 'names no file' },
  { outs: ['x.json', './X.json'], reason: 'is named twice' },
];

async function assertRefused(argv, reason, call) {
  const fake = fakeAws();
  const dir = process.env.AUTOPILOT_RESOURCES_DIR;
  const placesBefore = readHistory(dir).length;

  const { code, stderr } = await call(argv);

  assert.equal(code, 2, stderr.join('\n'));
  assert.equal(stderr.length, 1);
  assert.ok(stderr[0].startsWith('resources run: ') && stderr[0].includes(reason), stderr[0]);
  assert.deepEqual(fake.calls, []);
  assert.equal(readHistory(dir).length, placesBefore);
}

for (const [prefix, cases] of [['TC-cloud-run-outputs-02 ', AGREED], ['', ALSO]]) {
  for (const { outs, reason } of cases) {
    test(`${prefix}--out ${outs.length > 2 ? `given ${outs.length} times` : JSON.stringify(outs)} is refused before anything starts: ${reason}`, async () => {
      const { api } = world();
      await assertRefused(['--cwd', api, ...outs.flatMap((out) => ['--out', out]), '--', 'node', 'gen.mjs'], reason, runCloud);
    });
  }
}

test('TC-cloud-run-outputs-02 --out with no value is refused', async () => {
  const { api } = world();
  await assertRefused(['--cwd', api, '--out', '--', 'node', 'gen.mjs'], 'missing value: --out', runCloud);
});

for (const argv of [['run', 'cpu', '--out', 'a', '--', 'node', 'x'], ['run', 'cpu', '--short', '--out', 'a', '--', 'node', 'x']]) {
  test(`TC-cloud-run-outputs-02 ${argv.slice(0, -3).join(' ')} is refused: --out goes only with run cloud`, async () => {
    await assertRefused(argv, '--out is given only with run cloud', async (words) => {
      const stderr = [];
      return { code: await main(words, { err: (text) => stderr.push(text), out: () => {} }), stderr };
    });
  });
}

test('TC-cloud-run-outputs-02 an output beside the run\'s folder and one with a backslash are taken', async () => {
  const { root, api } = world();

  const ended = await runOut(api, ['../README.md', 'boards\\x.json'], "write('../README.md', 'new');\nwrite('boards/x.json', '{}');");

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  assert.equal(textAt(join(root, 'README.md')), 'new');
  assert.equal(textAt(join(api, 'boards', 'x.json')), '{}');
  assert.ok(ended.stderr.includes('resources run: brought back README.md (3 bytes)'));
});
