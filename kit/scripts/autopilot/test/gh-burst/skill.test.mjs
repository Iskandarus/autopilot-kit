import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SKILL = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '.claude', 'skills', 'autopilot', 'SKILL.md'), 'utf8');
const rateLimitRow = SKILL.split('\n').find((line) => line.startsWith('| `rate-limit`'));
const failedStep = SKILL.slice(SKILL.indexOf('### A failed step'), SKILL.indexOf('## Corrections'));

test('TC-gh-burst-retry-06 the rate-limit row and the failed step say the step already tried again', () => {
  for (const text of [rateLimitRow, failedStep]) {
    assert.match(text, /3 tries/);
    assert.match(text, /60 s and 120 s/);
    assert.match(text, /tried 3 times/);
    assert.match(text, /outlasted/);
  }
});
