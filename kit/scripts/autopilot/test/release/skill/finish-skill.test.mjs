import { TEMP } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const SKILL = readFileSync(join(KIT_FOLDER, '.claude/skills/autopilot/SKILL.md'), 'utf8');

test('TC-finish-task-06 the step table lists finish, and the loop and the stillOpen text name it for a parent and for a task whose pull request left the issue open', () => {
  assert.ok(TEMP);
  assert.match(SKILL, /^\| `finish N --evidence-file <file>` \|/m);
  assert.match(SKILL, /write the comment that its parts are done to a file and run `finish <parent> --evidence-file <file>`/);
  assert.match(SKILL, /tick its criteria with `edit-body`, write the evidence to a file and run `finish N --evidence-file <file>`; never set the column by hand/);
});
