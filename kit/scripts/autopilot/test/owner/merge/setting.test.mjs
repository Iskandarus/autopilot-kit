import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ConfigError, loadConfig } from '../../../config/load.mjs';
import { FLOOR } from '../../../owner/merge/paths.mjs';
import { MERGED_REF, mergedAutoMerge, mergedOwnerPaths } from '../../../owner/merge/setting.mjs';
import { sandboxConfig, writeConfig, writeFiles } from '../../config/support.mjs';

const OFF = { enabled: false, maxChangedLines: 800, ownerPaths: [] };
const ON = { enabled: true, maxChangedLines: 60, ownerPaths: ['autopilot-kit.json'] };

const withAutoMerge = (autoMerge) => ({ ...sandboxConfig(), ...(autoMerge === undefined ? {} : { autoMerge }) });

function loaded(raw) {
  const { root } = mainFolder();
  writeConfig(root, raw);
  return loadConfig(root);
}

function refusedField(autoMerge) {
  try {
    loaded(withAutoMerge(autoMerge));
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    assert.ok(error.message.includes(error.field), error.message);
    return error.field;
  }
  return assert.fail('the configuration loaded');
}

const gitIn = (root, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' });

function commit(root, files, message) {
  writeFiles(root, files);
  gitIn(root, ['add', '-A']);
  gitIn(root, ['commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
}

/** A repository whose origin/main holds `main` files and whose branch and working tree hold `branch` files on top. */
function repository({ main, branch }) {
  const { root } = mainFolder();
  gitIn(root, ['init', '-q', '-b', 'main']);
  commit(root, main, 'merged');
  gitIn(root, ['update-ref', MERGED_REF, 'HEAD']);
  commit(root, branch, 'branch');
  return root;
}

const configFile = (autoMerge) => ({ 'autopilot.config.json': JSON.stringify(withAutoMerge(autoMerge)) });

test('TC-auto-merge-setting-01 a config with no autoMerge loads it off, at 800 lines of code and with no owner paths', () => {
  assert.deepEqual(loaded(withAutoMerge(undefined)).autoMerge, OFF);
});

test('TC-auto-merge-setting-01 a config with autoMerge loads exactly the values written', () => {
  assert.deepEqual(loaded(withAutoMerge(ON)).autoMerge, ON);
});

test('TC-auto-merge-setting-02 a wrong autoMerge section is refused with the field named', () => {
  assert.equal(refusedField({ enabled: 'yes' }), 'autoMerge.enabled');
  assert.equal(refusedField({ maxChangedLines: 0 }), 'autoMerge.maxChangedLines');
  assert.equal(refusedField({ enable: true }), 'autoMerge.enable');
});

test('a wrong autoMerge of another form is refused with the field named too', () => {
  assert.equal(refusedField(true), 'autoMerge');
  assert.equal(refusedField({ maxChangedLines: 2.5 }), 'autoMerge.maxChangedLines');
  assert.equal(refusedField({ ownerPaths: 'autopilot-kit.json' }), 'autoMerge.ownerPaths');
  assert.equal(refusedField({ ownerPaths: ['../x'] }), 'autoMerge.ownerPaths[0]');
  assert.equal(refusedField({ ownerPaths: ['kit/**/*.json'] }), 'autoMerge.ownerPaths[0]');
});

test('TC-code-line-limit-06 a wrong autoMerge.generated is refused with the field named', () => {
  assert.equal(refusedField({ generated: 'kit/gen/' }), 'autoMerge.generated');
  assert.equal(refusedField({ generated: ['../x'] }), 'autoMerge.generated[0]');
});

test('TC-code-line-limit-06 autoMerge.generated loads as written, and is absent when it is not written', () => {
  assert.deepEqual(loaded(withAutoMerge({ ...ON, generated: ['kit/gen/'] })).autoMerge, { ...ON, generated: ['kit/gen/'] });
  assert.equal(Object.hasOwn(loaded(withAutoMerge(ON)).autoMerge, 'generated'), false);
  assert.equal(Object.hasOwn(loaded(withAutoMerge(undefined)).autoMerge, 'generated'), false);
});

test('TC-auto-merge-setting-03 the setting is read from origin/main: off there and on in the worktree is off', () => {
  const root = repository({ main: configFile(undefined), branch: configFile({ enabled: true }) });
  assert.equal(loadConfig(root).autoMerge.enabled, true);
  assert.deepEqual(mergedAutoMerge(root), OFF);
});

test('TC-auto-merge-setting-03 the setting is read from origin/main: on there and off in the worktree is on', () => {
  const root = repository({ main: configFile({ enabled: true }), branch: configFile({ enabled: false }) });
  assert.equal(loadConfig(root).autoMerge.enabled, false);
  assert.equal(mergedAutoMerge(root).enabled, true);
});

test('the setting is off with no origin/main or with a refused configuration there', () => {
  const { root } = mainFolder();
  gitIn(root, ['init', '-q', '-b', 'main']);
  assert.deepEqual(mergedAutoMerge(root), OFF);
  const refused = repository({ main: configFile({ enabled: true, maxChangedLines: 0 }), branch: {} });
  assert.deepEqual(mergedAutoMerge(refused), OFF);
});

test('the owner paths are those of origin/main, and every path is one when its lock or configuration cannot be read', () => {
  const lock = (files) => ({ 'autopilot-kit.lock.json': JSON.stringify({ files }) });
  const root = repository({ main: { ...configFile({ ownerPaths: ['notes/'] }), ...lock({ 'scripts/x.mjs': 'a' }) }, branch: configFile({ ownerPaths: [] }) });
  assert.equal(mergedOwnerPaths(root)('notes/a.md').entry, 'notes/');
  assert.equal(mergedOwnerPaths(root)('scripts/x.mjs').entry, 'autopilot-kit.lock.json');
  assert.equal(mergedOwnerPaths(root)('docs/a.md'), null);
  const broken = repository({ main: { ...configFile(undefined), 'autopilot-kit.lock.json': '{' }, branch: {} });
  assert.deepEqual(mergedOwnerPaths(broken)('docs/a.md'), { group: FLOOR, entry: 'autopilot-kit.lock.json' });
  const { root: none } = mainFolder();
  gitIn(none, ['init', '-q', '-b', 'main']);
  assert.deepEqual(mergedOwnerPaths(none)('docs/a.md'), { group: FLOOR, entry: 'autopilot.config.json' });
});

test('a lock missing on origin/main adds no owner paths, and a lock there that cannot be read makes every path one', () => {
  const lock = { 'autopilot-kit.lock.json': JSON.stringify({ files: { 'scripts/x.mjs': 'a' } }) };
  const unlocked = repository({ main: configFile(undefined), branch: lock });
  assert.equal(mergedOwnerPaths(unlocked)('scripts/x.mjs'), null);
  const unreadable = repository({ main: { ...configFile(undefined), ...lock }, branch: {} });
  const blob = gitIn(unreadable, ['rev-parse', `${MERGED_REF}:autopilot-kit.lock.json`]).toString().trim();
  const object = join(unreadable, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  chmodSync(object, 0o644);
  rmSync(object);
  assert.deepEqual(mergedOwnerPaths(unreadable)('docs/a.md'), { group: FLOOR, entry: 'autopilot-kit.lock.json' });
});
