import '../../../support/temp.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cli, folderWith } from './support.mjs';

const CASES = [
  [['history', '--hours', 'abc'], 'resources history: --hours takes a positive number, not abc'],
  [['history', '--hours', '0'], 'resources history: --hours takes a positive number, not 0'],
  [['history', '--all', '--hours', '3'], 'resources history: --all and --hours cannot be given together'],
  [['list', '--kind', 'x'], 'resources list: --kind is given only with history and run'],
  [['list', '--hours', '3'], 'resources list: --hours is given only with history'],
];

for (const [argv, message] of CASES) {
  test(`TC-history-command-03 ${argv.join(' ')} exits 2 with nothing on stdout and no file written`, async () => {
    const dir = folderWith([]);
    const before = (await cli(dir, ['dance'])).files;

    const result = await cli(dir, argv);

    assert.deepEqual([result.code, result.out, result.err], [2, '', message]);
    assert.deepEqual(result.files, before);
  });
}

test('TC-history-command-03 the history of an empty folder prints the empty window and writes no file', async () => {
  const dir = folderWith([]);
  const before = (await cli(dir, ['dance'])).files;

  const result = await cli(dir, ['history']);

  assert.deepEqual([result.code, result.out, result.files], [0, 'No run in that window.', before]);
});
