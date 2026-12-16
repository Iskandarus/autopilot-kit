import { TEMP } from '../support.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const SKILL = readFileSync(join(KIT_FOLDER, '.claude/skills/autopilot/SKILL.md'), 'utf8');
const RELEASES = readFileSync(join(KIT_FOLDER, '.claude/skills/autopilot/references/releases.md'), 'utf8');

const RULES = [
  ['the plan right after a release', /right after a release, plan the next one/i],
  ['no plan with no open task', /with no open task nothing is planned/i],
  ['the Lead plans alone', /plans it alone/],
  ['the step milestone', /`milestone <issue> <title>`/],
  ['a fifth of the time free', /a fifth of the time free/],
  ['the number told to the owner', /`release\.tellNumber`/],
  ['the owner is asked when every issue is closed', /every issue of the release is closed/],
  ['askBeforeRelease', /`release\.askBeforeRelease`/],
  ['way', /`release\.way`/],
  ['releaseReady', /`releaseReady/],
  ['the release task outside the milestone', /carries no milestone/],
];

test('TC-release-planned-after-tag-06 SKILL.md links the reference, which exists', () => {
  assert.ok(TEMP);
  assert.match(SKILL, /\]\(references\/releases\.md\)/);
});

for (const [name, pattern] of RULES) {
  test(`TC-release-planned-after-tag-06 references/releases.md holds ${name}`, () => {
    assert.match(RELEASES, pattern);
  });
}

test('TC-release-planned-after-tag-06 the rows of start, next and milestone name the new keys', () => {
  const row = (name) => SKILL.split('\n').find((line) => line.startsWith(`| \`${name}`));
  assert.match(row('start'), /`releaseReady: \[\{number, title, url, issues, ask, way\}\]`/);
  assert.match(row('start'), /`releaseReadyNotRead`/);
  assert.match(row('next'), /`releaseReady`/);
  assert.match(row('milestone'), /`told: true`/);
});
