import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const RELAY_DOC = join(import.meta.dirname, '..', '..', '..', '..', '..', 'docs', 'workflow', 'autopilot', 'relay.md');

test('TC-relay-denies-own-token-variable-06 the relay document says where the entry comes from', () => {
  const paragraph = readFileSync(RELAY_DOC, 'utf8').split('\n').find((line) => line.includes('service.tokenVariable') && line.includes('relay-settings.json'));

  assert.ok(paragraph);
  assert.match(paragraph, /entry already matches[^.]*no second entry/);
});
