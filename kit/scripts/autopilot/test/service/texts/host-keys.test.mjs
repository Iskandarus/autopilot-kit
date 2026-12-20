import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { text } from '../../../service/texts.mjs';

const STRINGS = JSON.parse(readFileSync(new URL('../../../strings.ru.json', import.meta.url), 'utf8'));
const RUSSIAN_RELAY = /(?<!\p{L})\u0440\u0435\u043b[\u0435\u0451]/iu;

const HOST_KEYS = {
  hostStopped: ['reason'],
  hostHeldByLimits: ['thresholds', 'windows'],
  hostStoppedResume: ['at', 'reason'],
  hostStoppedByHand: ['command', 'reason'],
  hostStillWaits: ['at', 'reason'],
  hostResuming: [],
  hostNotClearedReport: ['reason', 'session'],
  hostNotClearedCleanup: ['reason', 'session'],
  limitWindowLine: ['left', 'reset', 'window'],
  limitThresholdLine: ['threshold', 'window'],
};

const OLD_KEYS = {
  relayStopped: 'hostStopped',
  relayHeldByLimits: 'hostHeldByLimits',
  relayStoppedResume: 'hostStoppedResume',
  relayStoppedByHand: 'hostStoppedByHand',
  relayStillWaits: 'hostStillWaits',
  relayResuming: 'hostResuming',
  notClearedReport: 'hostNotClearedReport',
  notClearedCleanup: 'hostNotClearedCleanup',
};

const placeholdersOf = (template) => [...new Set([...template.matchAll(/\{(\w+)\}/g)].map(([, name]) => name))].sort();

function assertTakes(key, placeholders) {
  assert.equal(typeof STRINGS[key], 'string', key);
  assert.deepEqual(placeholdersOf(STRINGS[key]), placeholders);
  const values = Object.fromEntries(placeholders.map((name) => [name, `<${name}>`]));
  const filled = text(key, values);
  for (const name of placeholders) assert.ok(filled.includes(`<${name}>`), name);
  assert.doesNotMatch(filled, /\{\w+\}/);
}

for (const [key, placeholders] of Object.entries(HOST_KEYS)) {
  test(`strings.ru.json holds ${key}, which takes ${placeholders.length === 0 ? 'no placeholder' : placeholders.join(', ')}`, () => assertTakes(key, placeholders));
}

for (const [old, key] of Object.entries(OLD_KEYS)) {
  test(`TC-run-host-names-05 the old key ${old} holds the text of ${key} and takes the same placeholders`, () => {
    assert.equal(STRINGS[old], STRINGS[key]);
    assertTakes(old, HOST_KEYS[key]);
  });
}

test('TC-run-host-names-05 no text holds the Russian word for relay', () => {
  assert.match('\u0420\u0435\u043b\u0435\u044f', RUSSIAN_RELAY);
  assert.deepEqual(Object.entries(STRINGS).filter(([, template]) => RUSSIAN_RELAY.test(template)).map(([key]) => key), []);
});
