import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { text } from '../../../service/texts.mjs';

const SCRIPTS = fileURLToPath(new URL('../../../../', import.meta.url));
const STRINGS = JSON.parse(readFileSync(new URL('../../../strings.ru.json', import.meta.url), 'utf8'));
const HOST_DOC = new URL('../../../../../docs/workflow/autopilot/host.md', import.meta.url);
const OLD_FILE = ['old', 'names'].join('-');
const OLD_KEYS = ['relayHeldByLimits', 'relayStopped', 'relayStoppedResume', 'relayStoppedByHand', 'relayStillWaits', 'relayResuming', 'notClearedReport', 'notClearedCleanup'];
const HOST_KEYS = {
  hostHeldByLimits: ['thresholds', 'windows'],
  hostStopped: ['reason'],
  hostStoppedResume: ['at', 'reason'],
  hostStoppedByHand: ['command', 'reason'],
  hostStillWaits: ['at', 'reason'],
  hostResuming: [],
  hostNotClearedReport: ['reason', 'session'],
  hostNotClearedCleanup: ['reason', 'session'],
};

const placeholdersOf = (template) => [...new Set([...template.matchAll(/\{(\w+)\}/g)].map(([, name]) => name))].sort();

function scriptsOutsideTests() {
  return readdirSync(SCRIPTS, { recursive: true })
    .map((path) => path.replaceAll('\\', '/'))
    .filter((path) => path.endsWith('.mjs') && !path.split('/').includes('test'));
}

function oldNamesSection() {
  const doc = readFileSync(HOST_DOC, 'utf8');
  const start = doc.indexOf('\n## The old names\n');
  assert.notEqual(start, -1);
  const end = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, end === -1 ? undefined : end);
}

test('TC-drop-the-old-host-names-06 the file of the old names is gone', () => {
  assert.equal(existsSync(join(SCRIPTS, 'autopilot', 'host', `${OLD_FILE}.mjs`)), false);
});

test('TC-drop-the-old-host-names-06 strings.ru.json holds none of the eight old keys, and text of one throws', () => {
  assert.deepEqual(OLD_KEYS.filter((key) => key in STRINGS), []);
  assert.throws(() => text('relayStopped'), { message: 'No text "relayStopped" in strings.ru.json.' });
});

test('TC-drop-the-old-host-names-06 the eight host keys keep their placeholders', () => {
  for (const [key, placeholders] of Object.entries(HOST_KEYS)) assert.deepEqual(placeholdersOf(STRINGS[key]), placeholders, key);
});

test('TC-drop-the-old-host-names-06 no script outside the tests names an old key or the file of the old names', () => {
  const scripts = scriptsOutsideTests();
  assert.ok(scripts.includes('autopilot/skill.mjs'));
  const naming = scripts.filter((path) => {
    const source = readFileSync(join(SCRIPTS, path), 'utf8');
    return [...OLD_KEYS, OLD_FILE].some((name) => source.includes(name));
  });
  assert.deepEqual(naming, []);
});

test('TC-drop-the-old-host-names-06 the old names section of host.md speaks only of kits older than v15', () => {
  const section = oldNamesSection();

  assert.ok(section.includes('older than v15'));
  assert.deepEqual(['v15 line', 'dropped by v16', 'is read when', 'is read like'].filter((words) => section.includes(words)), []);
});
