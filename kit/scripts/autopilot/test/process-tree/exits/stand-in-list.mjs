// A stand-in for the process list of Windows, made only of the processes a test started: each is listed while the file it holds shows that it still lives, so a pid used again by another program is never listed or ended.

import { closeSync, constants, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeCheckFile } from '../../../process-tree/end.mjs';
import { alive, realSleep, WAIT_BOUND_MS, waitUntilGone } from '../../temp/grandchild.mjs';

export const FOLDER = 'KIT_TEST_STAND_IN_FOLDER';
export const REFUSED = 'KIT_TEST_STAND_IN_REFUSED';

const HOOK = new URL('./stand-in-hook.mjs', import.meta.url).href;
const NODE = 'node.exe';
const POLL_MS = 10;
const onWindows = process.platform === 'win32';
const SHARED_WITH_NOBODY = onWindows ? 0x10000000 : 0;

const liveFile = (folder, pid) => join(folder, `${pid}.live`);

/** Opens the live file of this process so that no other process can open it until this one is gone. */
export const holdLiveFile = (folder) => openSync(liveFile(folder, process.pid), constants.O_RDWR | constants.O_CREAT | SHARED_WITH_NOBODY);

export const recordStart = (folder, started) => writeCheckFile(join(folder, `${started.pid}.json`), started);

function holdsLiveFile(folder, pid) {
  try {
    closeSync(openSync(liveFile(folder, pid), 'r'));
    return !onWindows;
  } catch (error) {
    return error.code === 'EBUSY';
  }
}

function lives(folder, { pid }) {
  const deadline = Date.now() + WAIT_BOUND_MS;
  while (alive(pid) && !existsSync(liveFile(folder, pid)) && Date.now() < deadline) realSleep(POLL_MS);
  return alive(pid) && holdsLiveFile(folder, pid);
}

/** The recorded processes that still live, as rows of a process list; `refused` throws what a list that passed its bound throws. */
export function standInRows(folder, { refused = false } = {}) {
  if (refused) throw Object.assign(new Error('spawnSync powershell ETIMEDOUT'), { code: 'ETIMEDOUT' });
  const started = readdirSync(folder).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')));
  return started.filter((row) => lives(folder, row)).map((row) => ({ ...row, name: NODE, commandLine: NODE }));
}

function endRows(folder) {
  const rows = standInRows(folder);
  for (const row of rows) {
    try {
      process.kill(row.pid, 'SIGKILL');
    } catch {}
    waitUntilGone(row.pid, { isAlive: () => lives(folder, row) });
  }
  return rows.length;
}

/** The stand-in of the tree run in `folder`: `envOf(env)` preloads its hook in every process of the tree, `take` reads the list for the runner, with `refused` every read throws, and `endAll` ends what still lives. */
export function standInList(folder, { refused = false } = {}) {
  const records = join(folder, 'stand-in');
  mkdirSync(records, { recursive: true });
  return {
    envOf: (env = process.env) => ({ ...env, NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --import=${HOOK}`.trim(), [FOLDER]: records, [REFUSED]: refused ? 'yes' : '' }),
    take: () => standInRows(records, { refused }),
    endAll: () => { while (endRows(records) > 0); },
  };
}
