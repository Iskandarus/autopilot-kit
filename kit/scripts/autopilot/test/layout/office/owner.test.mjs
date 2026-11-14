import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { CONFIG_FILE, OWN_CONFIG_TEXT, OWN_FORM } from '../../../../form/rules/own-config.mjs';

const SCRIPT = join(import.meta.dirname, '..', '..', '..', '..', 'check-repo-form.mjs');
const WORD = String.fromCharCode(0x41f, 0x440, 0x438, 0x432, 0x435, 0x442);

function check(files) {
  const root = mkdtempSync(join(tmpdir(), 'office-form-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [path, text] of Object.entries({ ...files, [CONFIG_FILE]: OWN_CONFIG_TEXT })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: root });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: root });
  const run = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8' });
  return { code: run.status, out: run.stdout };
}

test('TC-office-shell-09 Cyrillic fails in office/lib/a.dart only, and its owner is the Flutter engineer', () => {
  const { code, out } = check({ 'office/lib/l10n/app_ru.arb': `{"a": "${WORD}"}\n`, 'office/lib/a.dart': `// ${WORD}
` });
  assert.equal(code, 1);
  assert.match(out, /office\/lib\/a\.dart/);
  assert.doesNotMatch(out, /app_ru\.arb/);
  assert.match(out, /Owners of the files above: the Flutter engineer\./);
});

test('TC-office-shell-09 the Russian ARB file of office alone passes', () => {
  const { code, out } = check({ 'office/lib/l10n/app_ru.arb': `{"a": "${WORD}"}\n` });
  assert.equal(code, 0, out);
});

function crowded(folder) {
  return Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`${folder}/f${index}.txt`, 'x\n']));
}

test('TC-office-shell-09 the root of office and its Windows runner may hold more than seven files, office/lib may not', () => {
  assert.equal(check({ ...crowded('office'), ...crowded('office/windows/runner') }).code, 0);
  const lib = check(crowded('office/lib'));
  assert.equal(lib.code, 1);
  assert.match(lib.out, /office\/lib\/ 9 files/);
});

test('TC-office-shell-09 each exemption of office carries a reason', () => {
  for (const path of ['office/', 'office/windows/runner/']) {
    const entry = OWN_FORM.exemptions.find((item) => item.path === path);
    assert.ok(entry, path);
    assert.match(entry.reason, /.+/, path);
  }
});
