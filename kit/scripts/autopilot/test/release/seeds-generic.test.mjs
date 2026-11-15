import { TEMP } from './support.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const SEED_FILES = ['.github/ISSUE_TEMPLATE/bug.md', '.github/ISSUE_TEMPLATE/task.md', '.github/ISSUE_TEMPLATE/config.yml', '.github/pull_request_template.md', 'docs/workflow/test-cases.md'];

const ASSUMPTIONS = [
  'flutter', '\\bdart\\b', '\\.arb\\b', 'emulator', '\\badb\\b', 'android', '\\bwindows\\b', 'device-windows', 'device-android', 'pen\\.dev', '\\.pen\\b', 'mockups',
  'supabase', 'postgrest', '\\brls\\b', 'tdlib', 'telegram', 'tg-resource-manager', 'tgrm', 'Iskandarus', 'app/', 'office/', 'dart_defines',
].map((pattern) => new RegExp(pattern, 'i'));

function scan(folder) {
  const found = [];
  for (const path of SEED_FILES) {
    const text = readFileSync(join(folder, path), 'utf8');
    for (const pattern of ASSUMPTIONS) if (pattern.test(text)) found.push(`${path}: ${pattern.source}`);
  }
  return found;
}

test('TC-kit-seeds-and-v1-02 the five seeds name no Flutter, device, design, Supabase, Telegram or project assumption', () => {
  assert.deepEqual(scan(KIT_FOLDER), []);
});

test('TC-kit-seeds-and-v1-02 the same scan finds each planted phrase in a copy of the seeds', () => {
  for (const phrase of ['flutter test', 'emulator-5554', 'docs/design/mockups', 'Supabase', 'device-android']) {
    const copy = mkdtempSync(join(TEMP, 'seed-scan-'));
    for (const path of SEED_FILES) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      cpSync(join(KIT_FOLDER, path), join(copy, path));
    }
    writeFileSync(join(copy, SEED_FILES[0]), `${readFileSync(join(copy, SEED_FILES[0]), 'utf8')}\n${phrase}\n`);
    const found = scan(copy);
    assert.ok(found.length > 0 && found.every((entry) => entry.startsWith(SEED_FILES[0])), `${phrase}: ${found}`);
  }
});
