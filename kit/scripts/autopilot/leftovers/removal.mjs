// The removal line of the leftovers ledger: which entries it takes, how each system quotes a path, and the answer of the command; it reads no ledger and removes nothing.

import { treeBytes } from '../parallel/clean/tree.mjs';
import { keyOf, protectionGuard, windowsStyle } from './protected.mjs';
import { usage } from './state.mjs';

export const SYSTEMS = ['windows', 'macos', 'linux'];
const DAY_MS = 24 * 60 * 60 * 1000;
const POWERSHELL_QUOTES = /['\u2018\u2019\u201A\u201B]/g;

export const osFor = (platform) => ({ win32: 'windows', darwin: 'macos' })[platform] ?? 'linux';

const powershellQuoted = (value) => `'${value.replace(POWERSHELL_QUOTES, '$&$&')}'`;
const shellQuoted = (value) => `'${value.replace(/'/g, "'\\''")}'`;

/** One line that removes every path for `os`, or null when there is none. */
export function removalCommand(paths, os) {
  if (paths.length === 0) return null;
  if (os === 'windows') return `Remove-Item -LiteralPath ${paths.map(powershellQuoted).join(',')} -Recurse -Force`;
  return `rm -rf -- ${paths.map(shellQuoted).join(' ')}`;
}

const heldByLiveProcess = (entry, alive) => Number.isInteger(entry.pid) && alive(entry.pid);

const unmarkedSince = (entry, days, alive, now) => entry.state === 'in use' && !heldByLiveProcess(entry, alive) && Date.parse(entry.since) < now - days * DAY_MS;

/** The entries a removal line may take: not in use, or in use with no live process and older than `olderThanDays`; kept ones only with `withKept`. */
export function selectEntries(entries, { project, holder, states, withKept = false, olderThanDays } = {}, { alive, now = Date.now() } = {}) {
  return entries.filter((entry) => {
    if (project && entry.project !== project) return false;
    if (holder && entry.holder !== holder) return false;
    if (states && !states.includes(entry.state)) return false;
    if (entry.keep != null && !withKept) return false;
    if (!usage(entry, alive).inUse) return true;
    return olderThanDays !== undefined && unmarkedSince(entry, olderThanDays, alive, now);
  });
}

const trimmed = (value, os) => value.replace(os === 'windows' ? /(?<=.)[\\/]+$/ : /(?<=.)\/+$/, '');

function outermost(paths, key) {
  const keyed = paths.map((value) => ({ value, key: key(value) }));
  const nested = (item, index) => keyed.some((other, at) => (other.key === item.key ? at < index : item.key.startsWith(`${other.key}/`)));
  return keyed.filter((item, index) => !nested(item, index)).map((item) => item.value);
}

/** The answer of the command for entries already selected: the line for `os` (the platform's by default), its paths, their bytes and the paths the guard keeps out. */
export function buildRemoval(entries, { os, platform = process.platform, guard, bytesOf = treeBytes } = {}) {
  const target = os ?? osFor(platform);
  const judge = guard ?? protectionGuard({ os: target, platform });
  const skipped = [];
  const taken = [];
  for (const entry of entries) {
    const reason = judge(entry.path);
    if (reason) skipped.push({ path: entry.path, reason });
    else taken.push(trimmed(entry.path, target));
  }
  const windows = windowsStyle(target, platform);
  const paths = outermost(taken, (value) => keyOf(value, windows));
  const bytes = paths.reduce((sum, value) => sum + bytesOf(value), 0);
  return { ok: true, os: target, command: removalCommand(paths, target), count: paths.length, bytes, skipped };
}
