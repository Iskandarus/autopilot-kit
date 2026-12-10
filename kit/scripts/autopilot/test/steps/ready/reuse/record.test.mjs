import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { readRecord, recordPath, recordsFolder, writeRecord } from '../../../../checks/record.mjs';
import { fakeGitHub } from '../../../support/fake-github.mjs';
import { ISSUE } from '../support.mjs';

test('writeRecord removes its temp file when the rename fails, throws the error and leaves only what was there', () => {
  const root = dirname(fakeGitHub().commonDir);
  const blocked = recordPath(root, ISSUE);
  mkdirSync(blocked, { recursive: true });
  writeFileSync(join(blocked, 'held.txt'), '');

  assert.throws(() => writeRecord(root, { issue: ISSUE }), (error) => typeof error.code === 'string');

  assert.deepEqual(readdirSync(recordsFolder(root)), [`${ISSUE}.json`]);
  assert.deepEqual(readdirSync(blocked), ['held.txt']);
  assert.equal(readRecord(root, ISSUE), null);
});
