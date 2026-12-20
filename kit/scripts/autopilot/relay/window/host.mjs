// A session's window: opened minimized in a console of its own, and ended with its whole process tree, every process checked by id and creation time.

import { spawnWindow, startLine } from './launch.mjs';
import { bySession, createdOf, endProcesses, snapshot } from '../../process-tree/table/processes.mjs';

export const EXIT_WAIT_MS = 15000;

const identity = ({ pid, created }) => ({ pid, created });

export function within(promise, ms) {
  let timer = null;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export async function endWindow({ root, id, exited, take = snapshot, kill, exitWaitMs = EXIT_WAIT_MS }) {
  const tree = endProcesses([root], { take, kill });
  const leftOver = bySession(take(), id).map(identity);
  const sweep = leftOver.length > 0 ? endProcesses(leftOver, { take, kill }) : null;
  const exit = await within(exited, exitWaitMs);
  return { tree, sweep, exit };
}

export function windowHost({ spawn = spawnWindow, take = snapshot, kill, exitWaitMs = EXIT_WAIT_MS } = {}) {
  return {
    open({ title, command, args, cwd, env, id }) {
      const window = spawn({ line: startLine({ title, command, args, minimized: true }), cwd, env });
      const root = { pid: window.pid, created: createdOf(take(), window.pid, window.startedAt) };
      return {
        pid: window.pid,
        root,
        line: window.line,
        startedAt: window.startedAt,
        ended: window.exited,
        end: () => endWindow({ root, id, exited: window.exited, take, kill, exitWaitMs }),
      };
    },
  };
}
