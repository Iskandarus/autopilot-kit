import '../../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { CONFIG_FILE, OWN_CONFIG_TEXT } from '../rules/own-config.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'check-repo-form.mjs');

function repoWith(files) {
  const root = mkdtempSync(join(tmpdir(), 'control-form-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [path, text] of Object.entries({ ...files, [CONFIG_FILE]: OWN_CONFIG_TEXT })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  return root;
}

function check(root) {
  const run = spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
  return { code: run.status, out: run.stdout };
}

test('TC-form-control-characters-04 passes a clean repository and refuses a raw NUL in a dart file', () => {
  const clean = check(repoWith({ 'lib/a.dart': 'const a = 1;\n' }));
  assert.equal(clean.code, 0, clean.out);
  assert.match(clean.out, /Repo form is clean\./);

  const dirty = check(repoWith({ 'lib/a.dart': '\u0000const a = 1;\n' }));
  assert.equal(dirty.code, 1, dirty.out);
  assert.match(dirty.out, /== non-ASCII characters/);
  assert.match(dirty.out, /lib\/a\.dart:1:1 U\+0000 \(control character\)/);
});
