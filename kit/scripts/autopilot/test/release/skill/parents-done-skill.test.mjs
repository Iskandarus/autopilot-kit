import { TEMP } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const SKILL = readFileSync(join(KIT_FOLDER, '.claude/skills/autopilot/SKILL.md'), 'utf8');
const startRow = SKILL.split('\n').find((line) => line.startsWith('| `start` |'));

test('TC-parents-done-at-start-06 the start row names parentsDone with its keys and parentsDoneNotRead', () => {
  assert.ok(TEMP);
  assert.ok(startRow);
  assert.match(startRow, /`parentsDone: \[\{number, title, column, parts\}\]`/);
  assert.match(startRow, /`parentsDoneNotRead`/);
});

test('TC-parents-done-at-start-06 the loop tells the Lead to close such a parent when its Done-when holds only its parts, else to comment and move it to Blocked or keep it', () => {
  assert.match(SKILL, /For each issue of `parentsDone` read its Done-when: when it holds only its parts, close it/);
  assert.match(SKILL, /otherwise comment what is left and move it to Blocked or keep it where it is/);
});
