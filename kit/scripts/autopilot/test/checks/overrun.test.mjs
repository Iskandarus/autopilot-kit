import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { runOneAsync } from '../../checks/run.mjs';
import { MINUTE, check, fixedNow, tempFolder } from '../heavy/history/support.mjs';

const folder = tempFolder();
after(() => rmSync(folder, { recursive: true, force: true }));

test('a run the cap ended names what it left in its temp folder in the log', async () => {
  const log = join(folder, 'overrun.log');
  const runner = async (command, args, options) => {
    writeFileSync(join(options.env.TEMP, 'leak-abc'), 'x');
    return { ok: false, status: null, timedOut: true, stdout: '', stderr: '', durationMs: options.timeoutMs };
  };

  const answer = await runOneAsync({ ...check('probe', 15), ownTemp: true }, log, { runner, now: fixedNow(), capMs: 3 * MINUTE });

  assert.equal(answer.overrun, true);
  assert.match(readFileSync(log, 'utf8'), /=> probe passed the short limit of 3 min, no verdict, and left in its temp folder: leak-abc\n/);
});
