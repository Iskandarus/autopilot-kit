import '../support/temp.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PRELOAD = pathToFileURL(fileURLToPath(new URL('../support/load/start-delay.mjs', import.meta.url))).href;
const TREE = fileURLToPath(new URL('../heavy/run/tree.test.mjs', import.meta.url));
const REPOSITORY = fileURLToPath(new URL('../config/repository.test.mjs', import.meta.url));
const START_DELAY_MS = 4000;
const LAST_RESORT_MS = 10 * 60 * 1000;

function runDelayed(file) {
  const { NODE_TEST_CONTEXT, ...inherited } = process.env;
  const env = { ...inherited, NODE_OPTIONS: `--import ${PRELOAD}`, AUTOPILOT_START_DELAY_MS: String(START_DELAY_MS), AUTOPILOT_START_DELAY_SKIP: '--test-reporter', NODE_NO_WARNINGS: '1' };
  const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], { env, encoding: 'utf8', timeout: LAST_RESORT_MS });
  const where = `status ${child.status}, signal ${child.signal}, error ${child.error}\n${child.stdout}${child.stderr}`;
  assert.equal(child.status, 0, where);
  assert.match(child.stdout, /^# fail 0$/m, where);
  assert.doesNotMatch(child.stdout, /did not happen in \d+ ms/, where);
  assert.deepEqual(readdirSync(tmpdir()).filter((entry) => entry.startsWith('kit-test-')).filter((entry) => child.stdout.includes(entry)), []);
  return child.stdout;
}

test('TC-load-proof-tests-01 the run limit test passes whole when every process of its tree starts 4000 ms late', () => {
  const output = runDelayed(TREE);

  assert.match(output, /^ok \d+ - TC-queued-run-limit-03 /m);
});

test('TC-load-proof-tests-02 the project config test passes whole when every process of its steps starts 4000 ms late', () => {
  const output = runDelayed(REPOSITORY);

  assert.doesNotMatch(readFileSync(REPOSITORY, 'utf8'), /timeout\s*:/);
  assert.equal(output.match(/^ok \d+ - TC-autopilot-project-config-02 /gm)?.length, 1);
});
