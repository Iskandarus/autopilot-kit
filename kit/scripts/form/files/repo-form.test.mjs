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

const GITLINK_ID = 'a'.repeat(40);

function repoWith(files, gitlinks = []) {
  const root = mkdtempSync(join(tmpdir(), 'control-form-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [path, text] of Object.entries({ ...files, [CONFIG_FILE]: OWN_CONFIG_TEXT })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: root });
  for (const path of gitlinks) {
    execFileSync('git', ['update-index', '--add', '--cacheinfo', `160000,${GITLINK_ID},${path}`], { cwd: root });
    mkdirSync(join(root, path), { recursive: true });
    writeFileSync(join(root, path, 'x.txt'), 'x\n');
  }
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  return root;
}

function check(root) {
  const run = spawnSync(process.execPath, [SCRIPT], { cwd: root, encoding: 'utf8' });
  return { code: run.status, out: run.stdout, err: run.stderr };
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

test('TC-form-gitlink-01 skips a tracked gitlink and ends with the clean line', () => {
  const run = check(repoWith({ 'docs/a.md': 'a\n' }, ['vendor/lib']));
  assert.equal(run.code, 0, run.out + run.err);
  assert.match(run.out, /3 files known to git/);
  assert.match(run.out, /== skipped\nvendor\/lib \(a folder in the index, not read\)/);
  assert.match(run.out, /Repo form is clean\./);
  assert.equal(run.err, '');
});

test('TC-form-gitlink-02 still reports a finding of another file beside a gitlink', () => {
  const run = check(repoWith({ 'docs/a.md': 'a\n', 'lib/a.dart': "const a = '\u00e9';\n" }, ['vendor/lib']));
  assert.equal(run.code, 1, run.out + run.err);
  assert.match(run.out, /== non-ASCII characters[^\n]*\nlib\/a\.dart:1:12 U\+00E9/);
  assert.match(run.out, /FAILED: repo form, 1 finding\(s\)\./);
  assert.doesNotMatch(run.err, /EISDIR/);
});

test('TC-form-gitlink-03 counts a gitlink as an entry of its folder', () => {
  const files = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`lib/f${i}.txt`, 'x\n']));
  const over = check(repoWith(files(7), ['lib/sub']));
  assert.equal(over.code, 1, over.out + over.err);
  assert.match(over.out, /lib\/ 8 files \(ceiling 7\)/);
  const within = check(repoWith(files(6), ['lib/sub']));
  assert.equal(within.code, 0, within.out + within.err);
});
