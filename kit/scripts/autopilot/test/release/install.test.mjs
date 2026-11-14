import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { PROJECT_FILES, bytesOf, install, lockOf, releaseSource, sampleProject, sha256, sourceBlob } from './support.mjs';

const source = releaseSource();
const project = sampleProject();
const result = install(project, source.url);
const lock = result.code === 0 ? lockOf(project) : { files: {} };
const locked = Object.keys(lock.files);

const REQUIRED = [
  'scripts/autopilot/skill.mjs',
  'scripts/autopilot/relay.mjs',
  'scripts/autopilot/analyze/analyze.mjs',
  'scripts/autopilot/run/journal.mjs',
  'scripts/autopilot/kit/kit.mjs',
  'scripts/check-repo-form.mjs',
  'scripts/form/check-commit-messages.mjs',
  'scripts/team-plugin/enabled-team-plugins.mjs',
  '.claude/skills/autopilot/SKILL.md',
  '.claude/skills/autopilot/references/quality.md',
  '.claude/skills/analyze-autopilot/SKILL.md',
  '.githooks/commit-msg',
  '.githooks/pre-push',
  'scripts/autopilot/settings.json',
  'scripts/autopilot/strings.ru.json',
];

const FORBIDDEN_PREFIXES = ['scripts/autopilot/live/', 'kit/', 'autopilot_service/', 'deploy/', 'tests/', 'docs/'];
const FORBIDDEN_PATHS = ['scripts/form/rules/own-config.mjs', 'scripts/form/rules/tree.mjs', 'README.md'];

test('TC-kit-to-autopilot-repo-01 install of the tagged HEAD exits 0 and locks every kit path with the hash of its source blob', () => {
  assert.equal(result.code, 0, result.stderr);
  for (const path of REQUIRED) {
    assert.ok(path in lock.files, `${path} is not in the lock`);
    assert.equal(lock.files[path], sha256(sourceBlob(source.bare, path)), `${path} lock hash is not its source blob`);
    assert.equal(sha256(bytesOf(project, path)), lock.files[path], `${path} on disk differs from the lock`);
  }
});

test('TC-kit-to-autopilot-repo-02 the lock names no test, live, own-config, README or repository-only path', () => {
  assert.equal(result.code, 0, result.stderr);
  assert.ok(locked.length > REQUIRED.length);
  const named = (path) => path.includes('/test/') || path.endsWith('.test.mjs') || path.endsWith('autopilot.config.json') || FORBIDDEN_PATHS.includes(path) || FORBIDDEN_PREFIXES.some((prefix) => path.startsWith(prefix));
  assert.deepEqual(locked.filter(named), []);
});

test('TC-kit-to-autopilot-repo-02 the sample keeps its own CLAUDE.md, agent and config byte for byte', () => {
  assert.equal(result.code, 0, result.stderr);
  for (const [path, text] of Object.entries(PROJECT_FILES)) assert.equal(bytesOf(project, path).toString('utf8'), text, path);
});

test('TC-kit-to-autopilot-repo-02 every relative import of an installed .mjs resolves to a path the lock lists', () => {
  assert.equal(result.code, 0, result.stderr);
  const known = new Set(locked);
  const unresolved = [];
  for (const path of locked.filter((entry) => entry.endsWith('.mjs'))) {
    const text = readFileSync(join(project, path), 'utf8');
    for (const [, target] of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const resolved = posix.normalize(posix.join(dirname(path), target));
      if (!known.has(resolved)) unresolved.push(`${path} -> ${resolved}`);
    }
  }
  assert.deepEqual(unresolved, []);
});
