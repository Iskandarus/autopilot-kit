// The docs extension rule of the repo form check, run as a subprocess in a throwaway git repository.

import '../autopilot/test/support/temp.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { CONFIG_FILE, OWN_CONFIG_TEXT, OWN_FORM } from './rules/own-config.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-repo-form.mjs');
const SECTION = '== HTML, CSS, JS files forbidden in docs/';

function repoWith(files) {
  const root = mkdtempSync(join(tmpdir(), 'docs-ext-'));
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
  const run = spawnSync('node', [SCRIPT], { cwd: root, encoding: 'utf8' });
  return { code: run.status, out: run.stdout };
}

function docsSection(out) {
  const after = out.split(SECTION)[1] ?? '';
  return after.split('\n').slice(1).filter((line) => line.trim() !== '').filter((line) => !/^(FAILED|Owners|Exceptions)/.test(line));
}

test('TC-html-mockups-mode-01 mockups and their tokens pass the check', () => {
  const root = repoWith({
    'docs/design/mockups/a.html': '<p>board</p>\n',
    'docs/design/mockups/tokens.css': ':root { --a: 1px; }\n',
  });
  const { code, out } = check(root);
  assert.equal(code, 0, out);
  assert.match(out.trim(), /Repo form is clean\.$/);
});

for (const file of ['docs/design/a.html', 'docs/design/x.css', 'docs/design/mockups/app.js', 'docs/design/mockups-old/a.html', 'docs/x.html']) {
  test(`TC-html-mockups-mode-02 ${file} is refused`, () => {
    const { code, out } = check(repoWith({ [file]: 'x\n' }));
    assert.equal(code, 1);
    assert.deepEqual(docsSection(out), [file]);
  });
}

test('TC-html-mockups-mode-03 a long mockup still fails on length', () => {
  const { code, out } = check(repoWith({ 'docs/design/mockups/long.html': '<p>x</p>\n'.repeat(400) }));
  assert.equal(code, 1);
  assert.match(out, /docs\/design\/mockups\/long\.html 400 lines/);
});

test('TC-html-mockups-mode-03 a mockup with a task reference still fails', () => {
  const { code, out } = check(repoWith({ 'docs/design/mockups/ref.html': `<p>see #${358}</p>\n` }));
  assert.equal(code, 1);
  assert.match(out, /ref\.html/);
  assert.deepEqual(docsSection(out), ['clean']);
});

test('TC-html-mockups-mode-03 the exemption entry carries a reason', () => {
  const entry = OWN_FORM.exemptions.find((item) => item.rules.includes('docs-extension') && item.path === 'docs/design/mockups/');
  assert.ok(entry && entry.reason.length > 0);
});
