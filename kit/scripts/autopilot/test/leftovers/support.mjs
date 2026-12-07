import { TEMP } from '../support/temp.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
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

export function run(dir, args, extra = {}) {
  const done = spawnSync(process.execPath, [COMMAND, ...args], { env: environment(dir, extra), encoding: 'utf8' });
  return { code: done.status, out: done.stdout.trim(), err: done.stderr };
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
