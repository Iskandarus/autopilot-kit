import '../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { CONFIG_FILE, OWN_CONFIG_TEXT } from '../form/rules/own-config.mjs';
import { fileURLToPath } from 'node:url';
import { enabledTeamPlugins } from './enabled-team-plugins.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-repo-form.mjs');
const MARKETPLACE = { name: 'example-teams', plugins: [{ name: 'example-team', source: './plugins/example-team' }] };
const SECTION = '== team plugins enabled in the committed settings';

function repoWith(settings) {
  const root = mkdtempSync(join(tmpdir(), 'team-plugin-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  const files = {
    '.claude-plugin/marketplace.json': JSON.stringify(MARKETPLACE),
    '.claude/settings.json': JSON.stringify(settings),
    [CONFIG_FILE]: OWN_CONFIG_TEXT,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  return root;
}

function check(root) {
  const run = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8' });
  return { code: run.status, out: run.stdout };
}

test('TC-team-plugin-08 committed settings that enable a plugin of the marketplace fail the check and name it', () => {
  const run = check(repoWith({ enabledPlugins: { 'example-team@example-teams': true } }));
  assert.equal(run.code, 1);
  assert.match(run.out, /\.claude\/settings\.json enables example-team@example-teams/);
});

test('TC-team-plugin-08 a false entry, an absent entry or a plugin of another marketplace passes', () => {
  for (const settings of [
    { enabledPlugins: { 'example-team@example-teams': false } },
    { permissions: { allow: [] } },
    { enabledPlugins: { 'logo-design@logo-design-skill': true } },
  ]) {
    const run = check(repoWith(settings));
    assert.equal(run.code, 0, run.out);
    assert.ok(run.out.includes(SECTION));
  }
});

test('TC-team-plugin-08 enabledTeamPlugins lists only the true entries of the marketplace', () => {
  const settings = { enabledPlugins: { 'a@example-teams': true, 'b@example-teams': false, 'c@other': true } };
  assert.deepEqual(enabledTeamPlugins(settings, MARKETPLACE), ['a@example-teams']);
  assert.deepEqual(enabledTeamPlugins(settings, null), []);
});
