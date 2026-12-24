import { TEMP } from '../support/temp.mjs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export { TEMP };
export const COMMAND = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'leftovers', 'leftovers.mjs');
export const START = Date.now();

let counter = 0;

export function machine() {
  counter += 1;
  const dir = join(TEMP, `machine-${counter}`);
  mkdirSync(dir, { recursive: true });
  return { dir, ledger: join(dir, 'leftovers.json'), files: () => readdirSync(dir), read: () => JSON.parse(readFileSync(join(dir, 'leftovers.json'), 'utf8')) };
}

const environment = (dir, extra) => {
  const env = { ...process.env, AUTOPILOT_RESOURCES_DIR: dir, ...extra };
  for (const [name, value] of Object.entries(extra)) if (value === undefined) delete env[name];
  return env;
};

export function run(dir, args, extra = {}, cwd = undefined) {
  const done = spawnSync(process.execPath, [COMMAND, ...args], { cwd, env: environment(dir, extra), encoding: 'utf8' });
  return { code: done.status, out: done.stdout.trim(), err: done.stderr };
}

/** Runs the command in `cwd` and answers its exit code and its output as printed, untrimmed. */
export function runRaw(dir, args, cwd) {
  const done = spawnSync(process.execPath, [COMMAND, ...args], { cwd, env: environment(dir, {}), encoding: 'utf8' });
  return { code: done.status, stdout: done.stdout, stderr: done.stderr };
}

/** A fresh folder under the temp folder holding one file of `bytes` bytes. */
export function folderWith(name, bytes) {
  counter += 1;
  const dir = join(TEMP, `${name}-${counter}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'data.bin'), 'x'.repeat(bytes));
  return dir;
}

/** A fresh git repository under the temp folder with one empty commit on main: its base folder, its root and a git runner in it. */
export function repository(name) {
  counter += 1;
  const base = join(TEMP, `${name}-${counter}`);
  const root = join(base, 'main');
  mkdirSync(root, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) git('config', key, value);
  git('commit', '-q', '--allow-empty', '-m', 'Start');
  return { base, root, git };
}

export function runAsync(dir, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [COMMAND, ...args], { env: environment(dir, {}), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('close', (code) => resolve({ code, out: out.trim(), err }));
  });
}

export const isFreshIso = (text) => Number.isFinite(Date.parse(text)) && new Date(text).toISOString() === text && Date.parse(text) >= START - 1000;
