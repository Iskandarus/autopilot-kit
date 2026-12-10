import '../temp.mjs';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const tempModule = pathToFileURL(fileURLToPath(new URL('../temp.mjs', import.meta.url))).href;
const PRINT = `import { realpathSync } from 'node:fs';
import { TEMP } from ${JSON.stringify(tempModule)};
console.log(JSON.stringify({ TEMP, real: realpathSync.native(TEMP), env: [process.env.TEMP, process.env.TMP, process.env.TMPDIR] }));`;

const bases = [];
after(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true, maxRetries: 3 });
});

function baseFolder() {
  const base = mkdtempSync(join(tmpdir(), 'kit-test-casing-base-'));
  bases.push(base);
  return base;
}

function runChild(tempValue) {
  const env = { ...process.env, TEMP: tempValue, TMP: tempValue, TMPDIR: tempValue };
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', PRINT], { env, encoding: 'utf8' });
  return JSON.parse(out);
}

test('TC-temp-casing-01 the temp root is the canonical path and is exported to TEMP, TMP and TMPDIR', () => {
  const base = baseFolder();
  const printed = runChild(base);
  assert.equal(printed.TEMP, printed.real);
  assert.ok(printed.TEMP.startsWith(realpathSync.native(base)), printed.TEMP);
  assert.deepEqual(printed.env, [printed.TEMP, printed.TEMP, printed.TEMP]);
});

test('TC-temp-casing-02 a temp folder spelled differently from the disk gives the disk spelling', (context) => {
  const base = baseFolder();
  const flipped = base.slice(0, 2) + base.slice(2).toUpperCase();
  if (!existsSync(flipped)) {
    context.skip('case-sensitive file system');
    return;
  }
  const printed = runChild(flipped);
  assert.ok(printed.TEMP.startsWith(realpathSync.native(base)), `${printed.TEMP} vs ${realpathSync.native(base)}`);
});
