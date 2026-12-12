import assert from 'node:assert/strict';
import { constants } from 'node:os';
import { config, useConfig } from '../../config/active.mjs';
import { validConfig } from '../../config/load.mjs';
import { replacePriority } from '../../process-tree/priority.mjs';
import { replaceRunner } from '../../shell.mjs';
import { sandboxConfig } from '../config/support.mjs';

export const BELOW_NORMAL = constants.priority.PRIORITY_BELOW_NORMAL;

export function twoChecks(priority) {
  const raw = sandboxConfig();
  raw.checks.areas = [];
  raw.checks.always = [{ name: 'first', run: ['first'] }];
  if (priority === undefined) delete raw.checks.priority;
  else raw.checks.priority = priority;
  return raw;
}

export function withPriority(priority) {
  const current = config();
  return useConfig({ ...current, checks: { ...current.checks, priority } });
}

/** Puts fakes for the priority calls, the stderr writer and the runner in place; `log` holds the order of calls and `started` each command with the priority it was asked to run at. */
export function recorders({ refuse, current = 0, refuseCheck } = {}) {
  const log = [];
  const stderr = [];
  const started = [];
  replacePriority({
    get: () => current,
    set: (pid, value) => {
      log.push(`priority(${value})`);
      assert.equal(pid, process.pid);
      if (refuse) throw Object.assign(new Error('refused'), { code: refuse });
    },
    write: (line) => stderr.push(line),
  });
  replaceRunner((command, args, options = {}) => {
    log.push(command);
    started.push({ command, priority: options.priority });
    return { ok: true, status: 0, timedOut: false, stdout: '', stderr: '', ...(refuseCheck && options.priority === 'belowNormal' ? { priorityRefused: refuseCheck } : {}) };
  });
  return { log, stderr, started };
}

export const restore = (previous) => {
  replacePriority(null);
  replaceRunner(null);
  if (previous) useConfig(previous);
};

export { validConfig };
