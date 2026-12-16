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

const sectionOf = (heading, next) => SKILL.slice(SKILL.indexOf(heading), SKILL.indexOf(next, SKILL.indexOf(heading)));
const NEVER = SKILL.slice(SKILL.indexOf('## Never'));
const sentencesNaming = (text, word) => text.split(/(?<=\.)\s+|\n/).filter((sentence) => sentence.includes(word));

test('TC-hold-untrusted-authors-06 the skill names the held output of issue N, the brief rule, the held rows of next and leaves owner-released to the owner', () => {
  const issueRow = SKILL.split('\n').find((line) => line.startsWith('| `issue N` |'));
  assert.match(issueRow, /`heldComments`/);
  assert.match(issueRow, /`bodyHeld/);

  const briefRule = SKILL.split('\n').find((line) => /^- Brief an agent\b/.test(line));
  assert.ok(briefRule, 'no rule about briefs');
  assert.match(briefRule, /only|other than/);
  assert.match(briefRule, /`issue N`/);
  assert.match(briefRule, /`heldComments`[^\n]*to the owner/);

  const heldRow = sectionOf('### What `next` returns', '## The board').split('\n').find((line) => line.startsWith('- `held`:'));
  assert.ok(heldRow, 'What next returns has no held bullet');
  assert.match(heldRow, /\{issue, title, author, association\}/);
  assert.match(heldRow, /the owner puts the label `owner-released`/);
  assert.match(heldRow, /`places\.held`/);

  assert.match(NEVER, /^- Set or remove the label `owner-released`/m);
  for (const sentence of sentencesNaming(SKILL.slice(0, SKILL.indexOf('## Never')), 'owner-released')) assert.match(sentence, /the owner (puts|sets|adds)/, sentence);
});
