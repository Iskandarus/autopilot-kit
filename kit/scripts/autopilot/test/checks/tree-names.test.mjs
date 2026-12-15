import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOne } from '../../checks/run.mjs';
import { check, fixedNow, tempFolder } from '../heavy/history/support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

const ended = [{ pid: 4242, name: 'dart.exe' }];

test('TC-tree-names-05 a timed-out run logs the processes it ended and its row carries them, a passing row does not', () => {
  const log = join(folder, 'timeout.log');
  const timedOut = () => ({ ok: false, status: null, timedOut: true, stdout: '', stderr: '', durationMs: 30 * 60 * 1000, ended });
  const passed = () => ({ ok: true, status: 0, stdout: '', stderr: '' });

  const answer = runOne(check('flutter test', 30), log, { runner: timedOut, now: fixedNow() });
  const fine = runOne(check('flutter test', 30), log, { runner: passed, now: fixedNow() });

  const text = readFileSync(log, 'utf8');
  assert.match(text, /=> flutter test timed out after 30 min \(limit 30 min\)/);
  assert.match(text, /ended on its time limit: dart\.exe \(4242\)\n/);
  assert.deepEqual(answer.row.ended, ended);
  assert.equal('ended' in fine.row, false);
});
