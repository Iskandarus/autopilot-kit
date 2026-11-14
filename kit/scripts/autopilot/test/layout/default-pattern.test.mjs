import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';

const SCRIPTS = join(import.meta.dirname, '..', '..', '..');
const SKIPPED = new Set(['node_modules', '.git']);
const TEST_NAME = /(\.test|-test|_test)\.[cm]?js$|^test-.*\.[cm]?js$|^test\.[cm]?js$/;

function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (SKIPPED.has(entry.name)) return [];
    const path = join(folder, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

function pickedByDefault(path) {
  const parts = relative(SCRIPTS, path).split(sep);
  const inTestFolder = parts.slice(0, -1).includes('test') && /\.[cm]?js$/.test(path);
  return inTestFolder || TEST_NAME.test(parts.at(-1));
}

test('TC-pack-autopilot-steps-05 the default node --test pattern does not pick drive-claude.mjs', () => {
  const picked = filesUnder(SCRIPTS).filter(pickedByDefault);

  assert.equal(picked.some((path) => path.endsWith('drive-claude.mjs')), false);
  assert.ok(picked.some((path) => path.endsWith('idle.test.mjs')));
  assert.ok(picked.some((path) => path.endsWith('cut.test.mjs')));
});

test('TC-pack-autopilot-steps-05 the relay driver sits where the two idle tests import it', () => {
  assert.equal(existsSync(join(SCRIPTS, 'autopilot', 'relay-drivers', 'drive-claude.mjs')), true);
});
