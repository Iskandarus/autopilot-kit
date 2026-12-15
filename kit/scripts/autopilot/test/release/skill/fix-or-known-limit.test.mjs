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
const stepLine = (prefix) => SKILL.split('\n').find((line) => line.startsWith(prefix));
const section = QUALITY.split(/^## /m).find((part) => part.startsWith('Fix or known limit'));

test('TC-fix-or-known-limit-01 quality.md holds the rule and steps 3 and 4 name it', () => {
  assert.ok(TEMP);
  assert.match(QUALITY, /^## Fix or known limit$/m);
  assert.match(section, /lost or damaged/);
  assert.match(section, /1 use in 100/);
  assert.match(section, /Known limit:/);
  assert.match(section, /docs\/known-limits\.md/);
  for (const prefix of ['3. **Lead review.**', '4. **QA**']) {
    const line = stepLine(prefix);
    assert.match(line, /references\/quality\.md/);
    assert.match(line, /rule 1/);
  }
});

test('TC-fix-or-known-limit-02 user data is never a known limit and a fault only a kit change cures is fixed', () => {
  assert.match(section, /never a known limit/);
  assert.match(section, /change of a kit file/);
});
