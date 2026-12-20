import { TEMP } from '../../support/temp.mjs';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { endTree } from '../../../process-tree/end.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { setup } from '../support.mjs';

export const scratch = () => mkdtempSync(join(TEMP, 'run-temp-'));

/** The folders of a run that stand in the temp folder of the caller. */
export const runFolders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('autopilot-run-'));

export async function until(condition, what, limit = 1000) {
  for (let turn = 0; turn < limit; turn += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`${what} did not happen`);
}

export function aliveOf(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The program text of a command that makes `made` in its temp folder, starts an idle child, and writes its temp folder and the two pids to the file `info`. */
export const idleScript = (info) => `const fs = require('node:fs'); const { join } = require('node:path'); const { spawn } = require('node:child_process');
const temp = process.env.TEMP;
fs.mkdirSync(join(temp, 'made'));
const kid = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.writeFileSync(${JSON.stringify(info)}, JSON.stringify({ temp, pid: process.pid, kid: kid.pid }));
setInterval(() => {}, 1000);`;

export const infoOf = (info) => JSON.parse(readFileSync(info, 'utf8'));

/** A run of `idleScript` on a stepped clock and a queue that notes whether the folder of the run is gone as each place is released. */
export function idleRun() {
  const info = join(scratch(), 'info.json');
  const clock = fakeClock({ stepped: true });
  const parts = setup({ clock });
  const released = [];
  const queue = Object.create(parts.queue);
  queue.release = (key, outcome) => {
    released.push({ outcome, folderGone: existsSync(info) && !existsSync(infoOf(info).temp) });
    return parts.queue.release(key, outcome);
  };
  const spec = { command: process.execPath, args: ['-e', idleScript(info)] };
  const started = () => existsSync(info);
  const cleanup = () => {
    if (!started()) return;
    const { pid, kid } = infoOf(info);
    for (const target of [kid, pid]) if (aliveOf(target)) endTree(target);
  };
  return { info, clock, dir: parts.dir, queue, released, spec, started, cleanup };
}

/** Waits until neither process of an `idleRun` is alive. */
export const treeGone = (info) => until(() => !aliveOf(infoOf(info).pid) && !aliveOf(infoOf(info).kid), 'the tree to end');
