import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { deviceNeed, hasTest } from '../../parallel/cases.mjs';

const CASE = "test('TC-office-shell-01 follows the newest entry', () {});\n";
const none = [{ id: 'TC-demo-01', level: 'unit', struck: false }];

function repoWith(files) {
  const root = mkdtempSync(join(tmpdir(), 'office-cases-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  return root;
}

test('TC-office-shell-08 the case finder finds TC-office-shell-01 in office/test', () => {
  assert.equal(hasTest(repoWith({ 'office/test/session_test.dart': CASE }), 'TC-office-shell-01'), true);
});

test('TC-office-shell-08 a case in office/lib is not a test', () => {
  assert.equal(hasTest(repoWith({ 'office/lib/session_test.dart': CASE }), 'TC-office-shell-01'), false);
});

test('TC-office-shell-08 an office path needs Desktop when no case names a device, docs alone need nothing', () => {
  assert.equal(deviceNeed(none, ['office/lib/a.dart']), 'Desktop');
  assert.equal(deviceNeed(none, ['docs/a.md']), null);
});
