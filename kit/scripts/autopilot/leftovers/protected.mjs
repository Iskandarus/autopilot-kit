// The paths a removal line never holds: relative paths, roots, the home and ledger folders, the main folder of the project, its git folder, what holds them, its registered worktrees, the paths of entries not taken and links.

import path from 'node:path';

export const windowsStyle = (os, platform) => os === 'windows' || platform === 'win32';

/** How paths compare: `windows` (any slash, any case), `folded` (any case, as on macOS) or `exact`. */
export const keyStyle = (os, platform) => {
  if (windowsStyle(os, platform)) return 'windows';
  return os === 'macos' || platform === 'darwin' ? 'folded' : 'exact';
};

/** A comparable form of an absolute path: normalized, with no trailing separator, slashes and case as `style` compares them. */
export function keyOf(value, style) {
  if (style === 'windows') return path.win32.normalize(value).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const key = path.posix.normalize(value).replace(/\/+$/, '');
  return style === 'folded' ? key.toLowerCase() : key;
}

/** The path without its trailing separators, a root left as it is. */
export const trimmed = (value, windows) => value.replace(windows ? /(?<=.)[\\/]+$/ : /(?<=.)\/+$/, '');

const rootUnder = (rules, value) => {
  const normal = rules.normalize(value);
  return rules.parse(normal).root === normal;
};

const isRoot = (value) => rootUnder(path.win32, value) || rootUnder(path.posix, value);

const DRIVE_OR_SHARE = /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/;

const rulesOf = (windows) => (windows ? path.win32 : path.posix);

const holds = (key, inner) => inner.startsWith(`${key}/`);

/** The guard of a removal line: a function of a path that answers the reason it stays out, or null when it may go in. */
export function protectionGuard({ os, platform = process.platform, home = null, env = {}, main = null, worktrees = [], gitDir = null, others = [], realpath = (value) => value, isLink = () => false, holdsLink = () => false }) {
  const windows = windowsStyle(os, platform);
  const style = keyStyle(os, platform);
  const absolute = (value) => (os === 'windows' ? DRIVE_OR_SHARE.test(value) : path.posix.isAbsolute(value) || (platform === 'win32' && DRIVE_OR_SHARE.test(value)));
  const formsOf = (value) => [...new Set([value, realpath(value)])];
  const keysOf = (values) => values.filter((value) => typeof value === 'string' && value !== '').flatMap(formsOf).map((value) => keyOf(value, style));
  const ledgerFolders = [home && rulesOf(windows).join(home, '.claude'), env.AUTOPILOT_RESOURCES_DIR];
  const folders = { home: keysOf([home]), ledger: keysOf(ledgerFolders), main: keysOf([main]), worktrees: keysOf(worktrees), git: keysOf([gitDir]), others: keysOf(others) };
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
    ['holds the git folder', folders.git],
  ];
  return (value) => {
    if (typeof value !== 'string' || value === '') return 'relative';
    const forms = formsOf(value);
    if (forms.some(isRoot)) return 'root';
    if (!absolute(value)) return 'relative';
    const keys = forms.map((form) => keyOf(form, style));
    for (const [reason, list] of same) if (keys.some((key) => list.includes(key))) return reason;
    if (keys.some((key) => folders.git.some((git) => key === git || holds(git, key)))) return 'git folder';
    for (const [reason, list] of held) if (keys.some((key) => list.some((inner) => holds(key, inner)))) return reason;
    if (keys.some((key) => folders.others.some((other) => key === other || holds(key, other)))) return 'holds an entry not taken';
    const own = trimmed(value, windows);
    if (isLink(own)) return 'link';
    if (holdsLink(own)) return 'holds a link';
    return null;
  };
}
