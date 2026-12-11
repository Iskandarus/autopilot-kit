import { TEMP } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const read = (path) => readFileSync(join(KIT_FOLDER, path), 'utf8');
const SKILL = read('.claude/skills/autopilot/SKILL.md');
const QUALITY = read('.claude/skills/autopilot/references/quality.md');

test('TC-issue-rest-steps-07 the step table lists issue, comment and edit-body', () => {
  assert.ok(TEMP);
  assert.match(SKILL, /^\| `issue N` \|/m);
  assert.match(SKILL, /^\| `comment N --body-file <file>` \|/m);
  assert.match(SKILL, /^\| `edit-body N --body-file <file>` \|/m);
});

test('TC-issue-rest-steps-07 neither the skill nor quality.md names the gh issue and pull request commands', () => {
  for (const text of [SKILL, QUALITY]) assert.doesNotMatch(text, /gh issue (view|comment|edit)|gh pr comment/);
});

test('TC-issue-rest-steps-07 the settings still deny gh api', () => {
  assert.ok(JSON.parse(read('scripts/autopilot/settings.json')).permissions.deny.includes('Bash(gh api *)'));
});
