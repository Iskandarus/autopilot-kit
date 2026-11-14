import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { OWN_CONFIG_TEXT } from '../../../form/rules/own-config.mjs';

const SCRIPT = readFileSync(join(import.meta.dirname, '..', '..', '..', 'check-repo-form.mjs'), 'utf8');

test('TC-pack-autopilot-steps-06 no reason string of the repo form check says the pen.dev MCP is out of reach', () => {
  assert.equal(/out of reach|its MCP/i.test(SCRIPT + OWN_CONFIG_TEXT), false);
});

test('TC-pack-autopilot-steps-06 the mockups exception names them as the source of the look', () => {
  assert.match(OWN_CONFIG_TEXT, /"path": "docs\/design\/mockups\/", "reason": "HTML mockups of boards are the source of the look/);
});
