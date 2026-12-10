import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
const SKILL_FOLDER = join(KIT_FOLDER, '.claude', 'skills', 'autopilot');
const SKILL = readFileSync(join(SKILL_FOLDER, 'SKILL.md'), 'utf8');
const QUALITY = readFileSync(join(SKILL_FOLDER, 'references', 'quality.md'), 'utf8');

function section(text, heading) {
  const start = text.indexOf(`## ${heading}`);
  assert.notEqual(start, -1, `${heading} section exists`);
  const next = text.indexOf('\n## ', start + 1);
  return text.slice(start, next === -1 ? undefined : next);
}

function paragraph(text, opening) {
  const found = text.split('\n').find((line) => line.startsWith(opening));
  assert.ok(found, `paragraph "${opening}" exists`);
  return found;
}

test('TC-owner-questions-01 the questions section names the four parts, the Russian text and keeps the old rules', () => {
  const questions = section(QUALITY, 'Questions for the owner').toLowerCase();
  for (const part of ['background', 'source of the conflict', 'essence', 'result of choosing']) {
    assert.ok(questions.includes(part), `names ${part}`);
  }
  assert.match(questions, /russian text of the bot/);
  assert.ok(questions.includes('(recommended)'));
  assert.ok(questions.includes('under 60 characters'));
});

test('TC-owner-questions-02 neither skill file allows "one or two sentences"', () => {
  assert.doesNotMatch(SKILL, /one or two sentences/i);
  assert.doesNotMatch(QUALITY, /one or two sentences/i);
});

test('TC-owner-questions-03 internal names come with their meaning and the skill points to the quality reference', () => {
  const questions = section(QUALITY, 'Questions for the owner');
  assert.ok(questions.includes('test case ID'));
  assert.ok(questions.includes('without saying what it is'));
  const decision = paragraph(SKILL, 'When the task needs a decision or a secret').toLowerCase();
  for (const part of ['background', 'source of the conflict', 'result of choosing']) {
    assert.ok(decision.includes(part), `names ${part}`);
  }
  assert.ok(decision.includes('references/quality.md'));
});
