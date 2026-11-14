import { readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const checkFolders = () => readdirSync(tmpdir()).filter((name) => name.startsWith('autopilot-check-'));

export const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Waits for the holder to exit, then removes the folders, retrying while they stay held; kills the holder and throws when the window ends. */
export async function releaseAndRemove(pid, folders, windowMs = 10000) {
  const deadline = Date.now() + windowMs;
  while (alive(pid) && Date.now() < deadline) await sleep(100);
  for (const name of folders) {
    for (;;) {
      try {
        rmSync(join(tmpdir(), name), { recursive: true, force: true });
        break;
      } catch (error) {
        if (Date.now() >= deadline || !['EPERM', 'EBUSY'].includes(error.code)) {
          const state = alive(pid) ? 'still alive' : 'gone';
          if (state === 'still alive') process.kill(pid);
          throw new Error(`cannot remove ${name} (${error.code}), holder pid ${pid} ${state}`);
        }
        await sleep(100);
      }
    }
  }
  if (alive(pid)) {
    process.kill(pid);
    throw new Error(`holder pid ${pid} was still alive after ${windowMs} ms`);
  }
}
