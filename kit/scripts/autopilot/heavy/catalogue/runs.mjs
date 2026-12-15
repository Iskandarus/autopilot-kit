// node scripts/autopilot/heavy/catalogue/runs.mjs [--json]: the heavy runs of this project.

import { pathToFileURL } from 'node:url';
import { config } from '../../config/active.mjs';
import { ConfigError, loadConfig } from '../../config/load.mjs';
import { historyOf } from '../history/store.mjs';
import { lessonsOf } from '../lessons/store.mjs';
import { git } from '../../shell.mjs';
import { catalogue } from './entries.mjs';

const USAGE = 'usage: runs.mjs [--json]';

function commonDirOf(folder) {
  try {
    return git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder);
  } catch {
    return undefined;
  }
}

const limitText = (entry) => (entry.seen ? 'no limit (seen)' : `limit ${entry.effectiveMinutes} min (configured ${entry.configuredMinutes})`);
const commandText = (entry) => (entry.command ? [entry.command, ...entry.args].join(' ') : '-');
const line = (entry) => `${entry.name}  ${commandText(entry)}  ${entry.folder}  ${limitText(entry)}  ${entry.priority ?? '-'}  ${entry.log ?? '-'}`;

/** Prints the catalogue and answers the exit code; `deps` swaps the configuration, the stores and the output in tests. */
export function main(argv, deps = {}) {
  const out = deps.out ?? ((text) => process.stdout.write(`${text}\n`));
  const err = deps.err ?? ((text) => process.stderr.write(`${text}\n`));
  if (argv.some((word) => word !== '--json')) {
    err(USAGE);
    return 2;
  }
  try {
    const folder = deps.cwd ?? process.cwd();
    const entries = catalogue(deps.config ?? (deps.configRoot ? loadConfig(deps.configRoot) : config()), {
      history: deps.history ?? historyOf(folder),
      lessons: deps.lessons ?? lessonsOf(folder),
      commonDir: deps.commonDir ?? commonDirOf(folder),
    });
    out(argv.includes('--json') ? JSON.stringify(entries, null, 2) : entries.map(line).join('\n'));
    return 0;
  } catch (error) {
    err(error instanceof ConfigError ? error.message : `runs: ${error.message}`);
    return error instanceof ConfigError ? 2 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
