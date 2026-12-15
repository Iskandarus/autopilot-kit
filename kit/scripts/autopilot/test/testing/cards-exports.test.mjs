import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import * as cards from '../../parallel/testing/cards.mjs';

const KIT = fileURLToPath(new URL('../../../../', import.meta.url));

function sources(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
    return entry.name.endsWith('.mjs') ? [path] : [];
  });
}

test('TC-drop-graphql-card-read-01 the testing cards module no longer exports cardOf and nothing in kit imports it', () => {
  const names = Object.keys(cards);

  assert.equal(names.includes('cardOf'), false);
  for (const name of ['testCards', 'testCardsOfRows', 'readCardWith', 'setCard', 'toReview', 'queueForTest', 'TESTING']) {
    assert.equal(names.includes(name), true, name);
  }
  const importers = sources(KIT).filter((file) => {
    const text = readFileSync(file, 'utf8');
    return /import\s*\{[^}]*\bcardOf\b[^}]*\}\s*from\s*['"][^'"]*testing\/cards\.mjs['"]/.test(text);
  });
  assert.deepEqual(importers.map((file) => relative(KIT, file)), []);
});
