import '../../autopilot/test/support/temp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-commit-messages.mjs');

test('TC-form-control-characters-05 still refuses a tab in a commit message', () => {
  const file = join(process.env.TEMP, 'message.txt');
  writeFileSync(file, 'Subject line\nbody\there\n');
  const run = spawnSync(process.execPath, [CHECK, '--plain', file], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stdout, /message:2:5 U\+0009 \(control character\)/);
});
