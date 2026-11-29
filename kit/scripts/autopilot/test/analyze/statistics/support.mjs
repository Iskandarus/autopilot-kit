// Runs the statistics reader as the skill does, in a git repository of its own with the fake service named by the variables, and reads back what it printed.

import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadConfig } from '../../../config/load.mjs';
import { childEnvironment } from '../../support/cli-shim.mjs';

const run = promisify(execFile);
export const READER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'analyze', 'statistics', 'read.mjs');
export const READ = 'GET /api/sessions';

/** A git repository for the reader, with run journals of the given names in its `.git/autopilot/`. */
export function project(journals = []) {
  const child = childEnvironment();
  const commonDir = join(child.cwd, '.git');
  if (journals.length > 0) mkdirSync(join(commonDir, 'autopilot'), { recursive: true });
  for (const name of journals) writeFileSync(join(commonDir, 'autopilot', name), '# Run journal\n');
  return { ...child, commonDir };
}

export const files = (folder) => readdirSync(folder, { recursive: true }).map(String).sort();

/** Runs the reader with `args` against `url` and `token`; answers its stdout lines and the first one parsed. */
export async function readStatistics(where, args, { url, token }) {
  const { urlVariable, tokenVariable } = loadConfig(where.cwd).service;
  const env = { ...where.env, [urlVariable]: url, [tokenVariable]: token };
  const { stdout } = await run(process.execPath, [READER, ...args], { env, cwd: where.cwd });
  const lines = stdout.split('\n').filter((line) => line.trim() !== '');
  return { lines, printed: JSON.parse(lines[0]) };
}
