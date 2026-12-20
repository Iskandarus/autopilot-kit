import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import fs, { chmodSync, readdirSync, statSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { restoreRunner } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { world } from '../in-cloud/support.mjs';
import { runOut, textAt } from './support.mjs';

afterEach(() => restoreRunner());

/** Makes the write of an output's temp file end half way with ENOSPC until the test ends, and answers the paths it was asked for. */
function fillDisk(t) {
  const real = fs.writeFileSync;
  const asked = [];
  const { mock } = t.mock.method(fs, 'writeFileSync', (path, data, ...rest) => {
    if (!String(path).endsWith('.autopilot-output')) return real(path, data, ...rest);
    asked.push(path);
    real(path, data.subarray(0, data.length / 2), ...rest);
    throw Object.assign(new Error('ENOSPC: injected'), { code: 'ENOSPC' });
  });
  syncBuiltinESMExports();
  t.after(() => {
    mock.restore();
    syncBuiltinESMExports();
  });
  return asked;
}

test('a write that fails half way leaves the old file and no temp file', async (t) => {
  const { api } = world();
  writeFiles(api, { 'boards/out.json': 'old' });
  const asked = fillDisk(t);

  const ended = await runOut(api, ['boards/out.json'], "write('boards/out.json', 'real');");

  assert.equal(asked.length, 1);
  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  assert.ok(ended.stderr.includes('resources run: output api/boards/out.json not brought back: it could not be written (ENOSPC)'), ended.stderr.join('\n'));
  assert.equal(textAt(join(api, 'boards', 'out.json')), 'old');
  assert.deepEqual(readdirSync(join(api, 'boards')), ['out.json']);
});

test('an output that replaces a file keeps its mode', { skip: process.platform === 'win32' && 'Windows has no such mode' }, async () => {
  const { api } = world();
  writeFiles(api, { 'tool.sh': 'old', 'shared.txt': 'old' });
  chmodSync(join(api, 'tool.sh'), 0o755);
  chmodSync(join(api, 'shared.txt'), 0o666);

  const ended = await runOut(api, ['tool.sh', 'shared.txt'], "write('tool.sh', 'real');\nwrite('shared.txt', 'real');");

  assert.equal(ended.code, 0, ended.stderr.join('\n'));
  for (const [name, mode] of [['tool.sh', 0o755], ['shared.txt', 0o666]]) {
    assert.equal(textAt(join(api, name)), 'real');
    assert.equal(statSync(join(api, name)).mode & 0o777, mode, name);
  }
});

test('outputs of 5 MiB in all come back, and one more byte is named', async () => {
  const { api } = world();
  const big = ['0.bin', '1.bin', '2.bin', '3.bin', '4.bin'];

  const ended = await runOut(api, [...big, 'more.txt', 'empty.txt'], `for (const name of ${JSON.stringify(big)}) write(name, Buffer.alloc(1048576, name));\nwrite('more.txt', 'x');\nwrite('empty.txt', '');`);

  assert.equal(ended.code, 1, ended.stderr.join('\n'));
  for (const name of big) assert.equal(statSync(join(api, name)).size, 1048576);
  assert.equal(textAt(join(api, 'empty.txt')), '');
  assert.equal(textAt(join(api, 'more.txt')), null);
  assert.ok(ended.stderr.includes('resources run: output api/more.txt not brought back: the outputs together are larger than the limit of 5 MiB'), ended.stderr.join('\n'));
  assert.ok(ended.last.startsWith('resources run: passed in the cloud, but 1 of 7 outputs did not come back ('), ended.last);
});
