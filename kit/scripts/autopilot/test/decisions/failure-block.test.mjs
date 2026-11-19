import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { logStep } from '../../run/events.mjs';

const KIT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKILL = '.claude/skills/autopilot/SKILL.md';
const QUALITY = '.claude/skills/autopilot/references/quality.md';
const read = (path) => readFileSync(`${KIT}${path}`, 'utf8');

const QUALITY_PATTERNS = [
  /`transient`[^\n]*recovery brief/,
  /`validation`[^\n]*fix the brief/,
  /`validation`[^\n]*owner's word/,
  /`permission`[^\n]*`business`[^\n]*`ask`/,
  /`permission`[^\n]*`business`[^\n]*Blocked/,
  /`escalation` event[^\n]*category/,
];
const SKILL_PATTERNS = [
  /\n### A failed step\n/,
  /decisions folder of the main folder by its absolute path/,
];

function missingFrom(files) {
  const checks = [[QUALITY, QUALITY_PATTERNS], [SKILL, SKILL_PATTERNS]];
  return checks.flatMap(([path, patterns]) => patterns.filter((pattern) => !pattern.test(files[path])).map((pattern) => `${path}: ${pattern}`));
}

test('TC-failure-block-in-kit-01 the kit skill and quality text give the Lead action per category and the escalation event carries it', () => {
  assert.deepEqual(missingFrom({ [SKILL]: read(SKILL), [QUALITY]: read(QUALITY) }), []);
  const text = `${read(SKILL)}\n${read(QUALITY)}`;
  assert.match(text, /`transient`[^\n]*recovery brief/);
  assert.match(text, /`permission`[^\n]*`business`[^\n]*Blocked/);

  const repo = mkdtempSync(join(tmpdir(), 'failure-block-journal-'));
  execFileSync('git', ['init', '-q', repo]);
  const folder = join(repo, '.git', 'autopilot');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'run-2026-11-19-1000.md'), 'Status: running\n');
  const result = logStep({ root: repo }, ['escalation', '{"issue":7,"category":"permission"}']);
  assert.equal(result.ok, true);
  const line = readFileSync(join(folder, 'run-2026-11-19-1000.events.jsonl'), 'utf8');
  assert.match(line, /"event":"escalation"/);
  assert.match(line, /"category":"permission"/);
});

test('TC-failure-block-in-kit-02 the check names the file and the pattern when the validation sentence or the heading is removed', () => {
  const files = { [SKILL]: read(SKILL), [QUALITY]: read(QUALITY) };
  const noSentence = files[QUALITY].replace("A case changes only with the owner's word.", '');
  const noHeading = files[SKILL].replace('### A failed step', '### Trouble');
  assert.notEqual(noSentence, files[QUALITY]);
  assert.notEqual(noHeading, files[SKILL]);

  const sentence = missingFrom({ ...files, [QUALITY]: noSentence });
  assert.equal(sentence.length, 1);
  assert.ok(sentence[0].startsWith(`${QUALITY}: `));
  assert.ok(sentence[0].includes("owner's word"));

  const heading = missingFrom({ ...files, [SKILL]: noHeading });
  assert.equal(heading.length, 1);
  assert.ok(heading[0].startsWith(`${SKILL}: `));
  assert.ok(heading[0].includes('A failed step'));
});
