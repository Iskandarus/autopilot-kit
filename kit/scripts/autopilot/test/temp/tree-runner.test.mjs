import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const SUPERVISOR = fileURLToPath(new URL('../../process-tree/supervise.mjs', import.meta.url));

const GRANDCHILD = "require('node:fs').writeFileSync('grandchild.pid', String(process.pid)); setInterval(() => {}, 1000); setTimeout(() => process.exit(), 20000);";

const CHECK_LIMIT_MS = 120000;

function folderWith(scripts) {
  const folder = mkdtempSync(join(tmpdir(), 'tree-runner-'));
  for (const [name, script] of Object.entries(scripts)) writeFileSync(join(folder, name), script);
  return folder;
}

function grandchildPid(folder) {
  const file = join(folder, 'grandchild.pid');
  return existsSync(file) ? Number(readFileSync(file, 'utf8')) : null;
}

test('the runner keeps the last bytes of a stream past its cap, with a line saying how much was cut', () => {
  const folder = folderWith({ 'loud.mjs': "for (let i = 0; i < 50; i += 1) process.stdout.write('a'.repeat(100));\nprocess.stdout.write('END');\nprocess.stderr.write('quiet');\n" });

  const supervised = spawnSync(process.execPath, [SUPERVISOR, JSON.stringify({ command: 'node', args: ['loud.mjs'], timeoutMs: 30000, settleMs: 2000, keepBytes: 1000 })], { cwd: folder, encoding: 'utf8', windowsHide: true });
  const result = JSON.parse(supervised.stdout);

  assert.equal(result.status === 0 && !result.timedOut, true);
  assert.equal(result.stdout, `[the first 4003 bytes of stdout were cut, the last 1000 are kept]\n${'a'.repeat(997)}END`);
  assert.equal(result.stderr, 'quiet');
});

test('TC-load-proof-time-bounds-03 a supervisor that fails ends the tree of its check before it exits, and says why in stderr', () => {
  const folder = folderWith({
    'tree.mjs': `import { spawn } from 'node:child_process';\nspawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'inherit', windowsHide: true });\n`,
    'break.mjs': "import { existsSync } from 'node:fs';\nconst wait = setInterval(() => {\n  if (!existsSync('grandchild.pid')) return;\n  clearInterval(wait);\n  throw new Error('supervisor broke');\n}, 50);\n",
  });
  try {
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(join(folder, 'break.mjs')).href, SUPERVISOR, JSON.stringify({ command: 'node', args: ['tree.mjs'], timeoutMs: CHECK_LIMIT_MS, settleMs: 2000, keepBytes: 1000 })], { cwd: folder, encoding: 'utf8', windowsHide: true, timeout: CHECK_LIMIT_MS });

    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /the supervisor of the check failed: Error: supervisor broke/);
    const pid = grandchildPid(folder);
    assert.ok(pid, 'the grandchild wrote its pid');
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } finally {
    const pid = grandchildPid(folder);
    if (pid) try { process.kill(pid); } catch {}
  }
});
