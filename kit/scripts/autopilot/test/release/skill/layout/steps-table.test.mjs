import { readSkill } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../../skill.mjs';

const ALONE = 'done-here';
const SKILL = readSkill('SKILL.md');

function tableFindings(text) {
  const lines = text.split('\n');
  const start = lines.indexOf('| Step | What it does |') + 2;
  const rows = lines.slice(start, lines.findIndex((line, index) => index >= start && !line.startsWith('|')));
  const named = rows.map((row) => /^\| `([a-z-]+)/.exec(row)?.[1] ?? row);
  const keys = Object.keys(steps);
  return [...keys.filter((key) => key !== ALONE && !named.includes(key)), ...named.filter((name) => !keys.includes(name))];
}

test('TC-skill-references-03 every step but done-here starts a row, and every row starts with a step', () => {
  assert.deepEqual(tableFindings(SKILL), []);
});

test('TC-skill-references-03 SKILL.md names done-here outside the table as a step of a chat working alone', () => {
  const lines = SKILL.split('\n').filter((line) => line.includes(`\`${ALONE}\``));
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /^\|/);
  assert.match(lines[0], /belong to a chat working alone/);
});

test('TC-skill-references-03 a table without the settled row is reported as settled, and an unknown row by its name', () => {
  const row = SKILL.split('\n').find((line) => line.startsWith('| `settled '));
  assert.deepEqual(tableFindings(SKILL.replace(`${row}\n`, '')), ['settled']);
  assert.deepEqual(tableFindings(SKILL.replace(row, `${row}\n| \`unknown-step\` | Nothing |`)), ['unknown-step']);
});
