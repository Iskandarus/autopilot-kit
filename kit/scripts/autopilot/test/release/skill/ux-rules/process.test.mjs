import { readSkill } from '../layout/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const SKILL = readSkill('SKILL.md');
const HEADING = 'What a brief names';

const section = (text, heading) => text.split(/^## /m).find((part) => part.startsWith(`${heading}\n`)) ?? '';

test('TC-ux-process-04 the brief text moved out of SKILL.md stands under its heading in quality.md, and SKILL.md names it', () => {
  const brief = section(readSkill('references/quality.md'), HEADING);
  for (const part of ['skill.mjs checks N', 'run cpu --short', '--alone', '--out <path>', 'secretFiles', 'resources.mjs kinds', '--why']) {
    assert.ok(brief.includes(part), part);
  }
  assert.ok(SKILL.includes(`see ${HEADING} in [references/quality.md](references/quality.md)`));
});
