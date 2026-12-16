import { TEMP } from './support.mjs';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

const SKILL_FILES = ['.claude/skills/autopilot/SKILL.md', '.claude/skills/autopilot/references/quality.md', '.claude/skills/autopilot/references/batches.md', '.claude/skills/autopilot/references/remote-checks.md', '.claude/skills/autopilot/references/releases.md'];
const [SKILL, QUALITY, BATCHES] = SKILL_FILES;

const ASSUMPTIONS = [
  'flutter', '\\bdart\\b', 'dart_defines', '\\.arb\\b', 'supabase', 'postgrest', '\\brls\\b', 'tdlib', 'code from Telegram', 'sign-in', 'app lock', 'checksums?', 'integrity of parts',
  'qa-desktop', 'qa-mobile', 'qa-both', '\\bwindows\\b', 'emulator', '\\badb\\b', 'android', '\\boffice/', 'app/', 'docs/design', 'mockups?', '\\.pen\\b',
  'scripts/(?!autopilot/)', '\\.githooks/', 'autopilot_service', 'deploy/',
].map((pattern) => new RegExp(pattern, 'i'));

function scan(folder) {
  const found = [];
  for (const path of SKILL_FILES) {
    const text = readFileSync(join(folder, path), 'utf8');
    for (const pattern of ASSUMPTIONS) if (pattern.test(text)) found.push(`${path}: ${pattern.source}`);
  }
  return found;
}

function plantedCopy(path, phrase) {
  const copy = mkdtempSync(join(TEMP, 'skill-scan-'));
  for (const file of SKILL_FILES) {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(KIT_FOLDER, file), join(copy, file));
  }
  writeFileSync(join(copy, path), `${readFileSync(join(copy, path), 'utf8')}\n${phrase}\n`);
  return copy;
}

test('TC-kit-skill-reads-config-04 TC-fix-or-known-limit-03 the skill and its two references name nothing of this project', () => {
  assert.deepEqual(scan(KIT_FOLDER), []);
});

test('TC-kit-skill-reads-config-04 the skill and the quality reference name autopilot.config.json and securityPaths', () => {
  for (const path of [SKILL, QUALITY]) {
    const text = readFileSync(join(KIT_FOLDER, path), 'utf8');
    assert.ok(text.includes('autopilot.config.json'), `${path} names no autopilot.config.json`);
    assert.ok(text.includes('securityPaths'), `${path} names no securityPaths`);
  }
});

const PLANTED = [
  [QUALITY, 'flutter analyze', ['flutter']],
  [SKILL, 'app/dart_defines.json', ['dart_defines', 'app/']],
  [BATCHES, 'qa-desktop', ['qa-desktop']],
  [QUALITY, 'RLS', ['\\brls\\b']],
  [SKILL, 'a code from Telegram', ['code from Telegram']],
  [SKILL, 'autopilot_service/', ['autopilot_service']],
];

for (const [path, phrase, patterns] of PLANTED) {
  test(`TC-kit-skill-reads-config-05 the scan reports ${path.split('/').at(-1)} and only ${patterns.join(' and ')} for a planted "${phrase}"`, () => {
    assert.deepEqual(scan(plantedCopy(path, phrase)), patterns.map((pattern) => `${path}: ${new RegExp(pattern, 'i').source}`));
  });
}
