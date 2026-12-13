// Where the machine's copy of the queue command lives and what it holds: a thin entry, the kit's scripts/autopilot/ tree beside it and a stamp of every placed file.

import { join } from 'node:path';
import { resourcesDir } from '../store.mjs';

export const ENTRY = 'resources.mjs';
export const TREE = 'autopilot-kit';
export const STAMP = `${TREE}/stamp.json`;
export const LOCK = `${TREE}.lock`;
export const QUEUE_COMMAND = 'scripts/autopilot/resources/resources.mjs';

const SCRIPTS = 'scripts/autopilot/';
const LEFT_OUT = ['scripts/autopilot/test/', 'scripts/autopilot/live/'];

/** The folder of the machine's commands: `resources/` of the machine's resources folder. */
export const machineFolder = (env = process.env) => join(resourcesDir(env), 'resources');

/** Whether the kit file `path` belongs in the machine's copy. */
export const inTree = (path) => path.startsWith(SCRIPTS) && !LEFT_OUT.some((prefix) => path.startsWith(prefix)) && !path.endsWith('.test.mjs');

export const ENTRY_BYTES = Buffer.from(`#!/usr/bin/env node
// The machine's queue of shared resources, placed by the autopilot kit; its code is in ${TREE}/ beside it, and ${STAMP} names the tag.

import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from ${JSON.stringify(`./${TREE}/${QUEUE_COMMAND}`)};

export { main };

function invokedDirectly() {
  try {
    const invoked = realpathSync(resolve(process.argv[1] ?? ''));
    const self = fileURLToPath(import.meta.url);
    return process.platform === 'win32' ? invoked.toLowerCase() === self.toLowerCase() : invoked === self;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  const stopping = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(name, () => stopping.abort());
  process.exitCode = await main(process.argv.slice(2), { signal: stopping.signal });
}
`);
