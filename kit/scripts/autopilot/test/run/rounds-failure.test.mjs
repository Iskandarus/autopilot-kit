import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROUNDS = fileURLToPath(new URL('./rounds.test.mjs', import.meta.url));
const PRELOAD = pathToFileURL(fileURLToPath(new URL('../support/load/fail-first.mjs', import.meta.url))).href;
const LAST_RESORT_MS = 10 * 60 * 1000;

const EXAMPLES = [['the first mkdtempSync fails with EPERM', 'mkdtemp:EPERM'], ['the first rmSync fails with EBUSY', 'rm:EBUSY']];

for (const [name, failure] of EXAMPLES) {
  test(`TC-machine-load-05 ${name}: rounds.test.mjs still passes whole`, () => {
    const { NODE_TEST_CONTEXT, ...inherited } = process.env;
    const env = { ...inherited, NODE_OPTIONS: `--import ${PRELOAD}`, AUTOPILOT_FAIL_FIRST: failure, NODE_NO_WARNINGS: '1' };

    const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ROUNDS], { env, encoding: 'utf8', timeout: LAST_RESORT_MS });

    const where = `status ${child.status}, signal ${child.signal}, error ${child.error}\n${child.stdout}${child.stderr}`;
    assert.equal(child.status, 0, where);
    assert.match(child.stdout, /^# fail 0$/m, where);
    assert.doesNotMatch(child.stdout, /^not ok/m, where);
    assert.match(child.stdout, /^# pass [1-9]/m, where);
    assert.deepEqual(readdirSync(tmpdir()).filter((entry) => entry.startsWith('kit-test-rounds')), [], 'the child left its temp folder');
  });
}
