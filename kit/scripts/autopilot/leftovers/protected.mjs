// The paths a removal line never holds: relative paths, roots, the home and ledger folders, the main folder of the project, what holds it, and its registered worktrees.

import { existsSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { worktreeRecords } from '../parallel/worktrees/records.mjs';

export const windowsStyle = (os, platform) => os === 'windows' || platform === 'win32';

/** A comparable form of an absolute path: normalized, no trailing separator, and with forward slashes in lower case when Windows judges it. */
export function keyOf(value, windows) {
  if (windows) return path.win32.normalize(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return path.posix.normalize(value).replace(/\/+$/, '');
}

const rootUnder = (rules, value) => {
  const normal = rules.normalize(value);
  return rules.parse(normal).root === normal;
};

const isRoot = (value) => rootUnder(path.win32, value) || rootUnder(path.posix, value);

const rulesOf = (windows) => (windows ? path.win32 : path.posix);

const readReal = (value) => {
  try {
    return realpathSync.native(value);
  } catch {
    return value;
  }
};

const readLink = (value) => {
  try {
    return lstatSync(value).isSymbolicLink();
  } catch {
    return false;
  }
};

/** The guard of a removal line: a function of a path that answers the reason it stays out, or null when it may go in. */
export function protectionGuard({ os, platform = process.platform, home = null, env = {}, main = null, worktrees = [], realpath = (value) => value, isLink = () => false }) {
  const windows = windowsStyle(os, platform);
  const absolute = (value) => rulesOf(os === 'windows').isAbsolute(value) || rulesOf(platform === 'win32').isAbsolute(value);
  const formsOf = (value) => [...new Set([value, realpath(value)])];
  const keysOf = (values) => values.filter((value) => typeof value === 'string' && value !== '').flatMap(formsOf).map((value) => keyOf(value, windows));
  const ledgerFolders = [home && rulesOf(windows).join(home, '.claude'), env.AUTOPILOT_RESOURCES_DIR];
  const folders = { home: keysOf([home]), ledger: keysOf(ledgerFolders), main: keysOf([main]), worktrees: keysOf(worktrees) };
  const same = [
    ['home folder', folders.home],
    ['ledger folder', folders.ledger],
    ['main folder', folders.main],
    ['worktree', folders.worktrees],
  ];
  const held = [
    ['holds the main folder', folders.main],
    ['holds a worktree', folders.worktrees],
    ['holds the home folder', folders.home],
    ['holds the ledger folder', folders.ledger],
  ];
  return (value) => {
    if (typeof value !== 'string' || value === '') return 'relative';
    const forms = formsOf(value);
    if (forms.some(isRoot)) return 'root';
    if (!absolute(value)) return 'relative';
    const keys = forms.map((form) => keyOf(form, windows));
    for (const [reason, list] of same) if (keys.some((key) => list.includes(key))) return reason;
    for (const [reason, list] of held) if (keys.some((key) => list.some((inner) => inner.startsWith(`${key}/`)))) return reason;
    if (isLink(value)) return 'link';
    return null;
  };
}

function insideRepository(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) return true;
    if (path.dirname(dir) === dir) return false;
  }
}

/** The main folder and the registered worktrees of the repository `cwd` lies in; none outside a repository, a refusal when git cannot list them inside one. */
export function projectFolders(cwd) {
  try {
    const records = worktreeRecords(cwd);
    return { main: records[0]?.path ?? null, worktrees: records.map((record) => record.path) };
  } catch (error) {
    if (insideRepository(cwd)) throw new Error(`the worktrees of the repository at ${cwd} cannot be read (${error.message}); nothing is printed`);
    return { main: null, worktrees: [] };
  }
}

/** The guard of the machine the command runs on: its home, ledger folders, project folders, real paths and links. */
export const machineGuard = ({ os, platform, home, env, cwd }) => protectionGuard({ os, platform, home, env, ...projectFolders(cwd), realpath: readReal, isLink: readLink });
