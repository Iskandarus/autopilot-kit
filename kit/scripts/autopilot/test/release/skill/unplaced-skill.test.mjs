import { TEMP } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const read = (path) => readFileSync(join(KIT_FOLDER, path), 'utf8');
const SKILL = read('.claude/skills/autopilot/SKILL.md');
const REFERENCE = read('.claude/skills/autopilot/references/session/unplaced.md');

test('TC-unplaced-tasks-07 the step table names unplaced and place', () => {
  assert.ok(TEMP);
  assert.match(SKILL, /^\| `unplaced` \|/m);
  assert.match(SKILL, /^\| `place N <position> "<reason>"` \|/m);
});

test('TC-unplaced-tasks-07 the skill says when the agent runs, that an empty list starts none, and what it returns', () => {
  assert.match(SKILL, /Before the first `next` of a session, in the editor chat and in a hosted session alike/);
  assert.match(SKILL, /run `unplaced` right after `start`/);
  assert.match(SKILL, /when `missing` is empty go on to `next` and start no agent/);
  assert.match(SKILL, /final position and a one-line reason, or "no row" with the reason/);
  assert.match(SKILL, /^\| `Explore`, placing the tasks `unplaced` lists \| `sonnet` \| `medium` \|$/m);
});

test('TC-unplaced-tasks-07 the reference holds the prompt, the return format and no task number or Russian', () => {
  assert.match(REFERENCE, /after `start` and before the first `next`, in the editor chat and in a hosted session/);
  assert.match(REFERENCE, /only when `unplaced` lists something in `missing`/);
  assert.match(REFERENCE, /`Explore` call, `model: sonnet`, `effort: medium`/);
  assert.match(REFERENCE, /<issue> <position> <one-line reason>/);
  assert.match(REFERENCE, /<issue> no row <one-line reason>/);
  assert.doesNotMatch(REFERENCE, /#\d/);
  assert.doesNotMatch(REFERENCE, /\p{Script=Cyrillic}/u);
  assert.doesNotMatch(REFERENCE, /[^\x00-\x7F]/);
});
