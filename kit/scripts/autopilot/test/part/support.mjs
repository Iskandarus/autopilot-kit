// A real repository in the temp folder and the measure command run on it.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMP } from '../support/temp.mjs';
import { writeFiles } from '../config/support.mjs';

const MEASURE = fileURLToPath(new URL('../../live/part/measure.mjs', import.meta.url));

const git = (repo, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: repo, encoding: 'utf8' });

export const head = (repo) => git(repo, 'rev-parse', 'HEAD').trim();
export const status = (repo) => git(repo, 'status', '--porcelain');

/** A repository on `main` with the files committed. */
export function makeRepo(files) {
  const repo = mkdtempSync(join(TEMP, 'repo-'));
  git(repo, 'init', '-q', '-b', 'main');
  commit(repo, files);
  return repo;
}

/** Commits the files written and the paths removed. */
export function commit(repo, files, removed = []) {
  writeFiles(repo, files);
  for (const path of removed) rmSync(join(repo, path));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'change');
}

export function measureIn(repo, rule, extra = ['--ref', 'main']) {
  const file = join(TEMP, `rule-${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(file, typeof rule === 'string' ? rule : JSON.stringify(rule));
  return measureWith(repo, ['--rule', file, ...extra]);
}

export function measureWith(repo, args) {
  const result = spawnSync(process.execPath, [MEASURE, '--repo', repo, ...args], { encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The rows of the merges after one commit that applies the change to the base. */
export function afterChange(base, files, rule, removed = []) {
  const repo = makeRepo(base);
  commit(repo, files, removed);
  const { stdout } = measureIn(repo, rule);
  return JSON.parse(stdout).merges[0];
}

export const JAVASCRIPT_PROJECT = {
  'src/money.mjs': 'export const money = 1;\n',
  'src/cart.mjs': "import { money } from './money.mjs';\nexport const cart = money;\n",
  'src/cli.mjs': 'export const cli = 1;\n',
  'src/lonely.mjs': 'export const lonely = 1;\n',
  'test/cart.test.mjs': "import '../src/cart.mjs';\n",
  'test/cli.test.mjs': "const cli = new URL('../src/cli.mjs', import.meta.url);\n",
  'test/user.test.mjs': 'export {};\n',
  'docs/guide.md': 'guide\n',
  'package.json': '{}\n',
};
