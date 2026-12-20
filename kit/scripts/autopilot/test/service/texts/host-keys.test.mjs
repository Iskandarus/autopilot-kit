import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { text } from '../../../service/texts.mjs';

const STRINGS = JSON.parse(readFileSync(new URL('../../../strings.ru.json', import.meta.url), 'utf8'));

const HOST_KEYS = {
  relayStopped: ['reason'],
  relayHeldByLimits: ['thresholds', 'windows'],
  relayStoppedResume: ['at', 'reason'],
  relayStoppedByHand: ['command', 'reason'],
  relayStillWaits: ['at', 'reason'],
  relayResuming: [],
  notClearedReport: ['reason', 'session'],
  notClearedCleanup: ['reason', 'session'],
  limitWindowLine: ['left', 'reset', 'window'],
  limitThresholdLine: ['threshold', 'window'],
};

const placeholdersOf = (template) => [...new Set([...template.matchAll(/\{(\w+)\}/g)].map(([, name]) => name))].sort();

for (const [key, placeholders] of Object.entries(HOST_KEYS)) {
  test(`strings.ru.json holds ${key}, which takes ${placeholders.length === 0 ? 'no placeholder' : placeholders.join(', ')}`, () => {
    assert.equal(typeof STRINGS[key], 'string');
    assert.deepEqual(placeholdersOf(STRINGS[key]), placeholders);

    const values = Object.fromEntries(placeholders.map((name) => [name, `<${name}>`]));
    const filled = text(key, values);
    for (const name of placeholders) assert.ok(filled.includes(`<${name}>`), name);
    assert.doesNotMatch(filled, /\{\w+\}/);
  });
}
