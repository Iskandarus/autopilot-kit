// The relay's side of a session window: starts the hidden session host that opens it, and ends the host's whole tree and the session's record.

import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EXIT_WAIT_MS, endWindow } from './host.mjs';
import { exitOf, startLine } from './launch.mjs';
import { createdOf, snapshot } from '../../process-tree/table/processes.mjs';
import { recordPath } from './records.mjs';

const SESSION_HOST = fileURLToPath(new URL('./session-host.mjs', import.meta.url));

export function spawnHost({ spec, cwd, env }) {
  const startedAt = Date.now();
  const child = spawn(process.execPath, [SESSION_HOST, JSON.stringify(spec)], { cwd, env, stdio: 'ignore', windowsHide: true, detached: true });
  return { pid: child.pid, startedAt, exited: exitOf(child) };
}

export function hostedWindows({ folder, spawn: start = spawnHost, take = snapshot, kill, exitWaitMs = EXIT_WAIT_MS } = {}) {
  let relay = null;
  return {
    open({ title, command, args, cwd, env, id }) {
      const line = startLine({ title, command, args, minimized: true });
      relay ??= { pid: process.pid, created: take().find((p) => p.pid === process.pid)?.created ?? null };
      const record = recordPath(folder, id);
      const host = start({ spec: { relay, title, command, args, id, record }, cwd, env });
      const root = { pid: host.pid, created: createdOf(take(), host.pid, host.startedAt) };
      return {
        pid: host.pid,
        root,
        line,
        startedAt: host.startedAt,
        ended: host.exited,
        async end({ exitWaitMs: waitMs = exitWaitMs } = {}) {
          const end = await endWindow({ root, id, exited: host.exited, take, kill, exitWaitMs: waitMs });
          rmSync(record, { force: true });
          return end;
        },
      };
    },
  };
}
