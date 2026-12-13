import { MINUTE, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const folder = realpathSync(tempFolder());
after(() => rmSync(folder, { recursive: true, force: true }));

const entriesTest = join(dirname(fileURLToPath(import.meta.url)), 'entries.test.mjs');

const git = (cwd, ...args) => {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

test('TC-catalogue-own-lessons-01 a repository whose lessons hold a 45 minute floor does not change what the catalogue tests see', () => {
  const repository = join(folder, 'repository');
  git(folder, 'init', '-q', repository);
  const lessons = [{ kind: 'timeout', check: 'node --test', count: 1, firstSeen: 0, lastSeen: 0, what: 'limit passed', floorMs: 45 * MINUTE }];
  mkdirSync(join(repository, '.git', 'autopilot'), { recursive: true });
  writeFileSync(join(repository, '.git', 'autopilot', 'lessons.json'), JSON.stringify(lessons));
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('NODE_TEST')) delete env[name];
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', entriesTest], { cwd: repository, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /# pass 2\b/);
  assert.match(result.stdout, /# fail 0\b/);
});
