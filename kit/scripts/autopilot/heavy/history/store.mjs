// The record of every real run of a check, per repository, in the git common dir so every worktree shares it.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { git } from '../../shell.mjs';
import { checkClaim, checkLimit } from './limit.mjs';

const KEPT_PER_KEY = 20;
const OUTCOMES = ['passed', 'failed', 'timedOut'];

export const historyKey = ({ name, command, args = [] }) => `${name} :: ${[command, ...args].join(' ')}`;

const isEntry = (entry) => entry !== null && typeof entry === 'object' && OUTCOMES.includes(entry.outcome) && Number.isFinite(entry.ms) && entry.ms >= 0 && typeof entry.at === 'string';

function readAll(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, entries]) => Array.isArray(entries)).map(([key, entries]) => [key, entries.filter(isEntry)]));
  } catch {
    return {};
  }
}

function writeAll(file, data) {
  const temp = `${file}.${process.pid}.tmp`;
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`);
    renameSync(temp, file);
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {}
    throw error;
  }
}

/** The history kept in `file`; it never throws, so a history that cannot be read or written never stops a run. */
export function openHistory(file) {
  return {
    limit: (check, configuredMs, floorMs = 0) => checkLimit(configuredMs, readAll(file)[historyKey(check)] ?? [], floorMs),
    claim: (check, limitMs) => checkClaim(limitMs, readAll(file)[historyKey(check)] ?? []),
    keys: () => Object.keys(readAll(file)),
    record(check, entry) {
      try {
        const data = readAll(file);
        const key = historyKey(check);
        data[key] = [...(data[key] ?? []), entry].slice(-KEPT_PER_KEY);
        writeAll(file, data);
      } catch {
        return false;
      }
      return true;
    },
  };
}

export function historyFile(folder) {
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder);
  return join(common, 'autopilot', 'heavy', 'history.json');
}

/** The history of the repository `folder` belongs to, or none when `folder` is not in one. */
export function historyOf(folder) {
  try {
    return existsSync(folder) ? openHistory(historyFile(folder)) : null;
  } catch {
    return null;
  }
}
