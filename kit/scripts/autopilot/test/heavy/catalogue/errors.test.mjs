import { runCli, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { CONFIG_FILE } from '../../../config/load.mjs';
import { main } from '../../../heavy/catalogue/runs.mjs';

test('TC-run-catalogue-05 an unknown run name exits 2 and lists the known names', async () => {
  const result = await runCli(['run', 'cpu', '--run', 'nope', '--cwd', 'D:/wt/task-7'], { dir: tempFolder() });
  assert.equal(result.code, 2);
  assert.match(result.err, /unknown run "nope"; the known runs are check-repo-form, node --test, flutter test \(app\)$/);
  assert.deepEqual(result.calls, []);
});

test('TC-run-catalogue-05 --run with a command after -- is a usage error', async () => {
  const result = await runCli(['run', 'cpu', '--run', 'node --test', '--cwd', 'D:/wt/task-7', '--', 'node', '-e', '1'], { dir: tempFolder() });
  assert.equal(result.code, 2);
  assert.match(result.err, /--run and a command after -- cannot be given together$/);
  assert.deepEqual(result.calls, []);
});

test('TC-run-catalogue-05 an invalid configuration makes runs exit 2 with the configuration error', () => {
  const root = tempFolder();
  writeFileSync(join(root, CONFIG_FILE), '{ "repository": 5 }');
  const err = [];
  const code = main([], { cwd: root, configRoot: root, err: (text) => err.push(text), out: () => {} });
  assert.equal(code, 2);
  assert.match(err.join('\n'), /^autopilot\.config\.json: project must be an object\.$/);
});
