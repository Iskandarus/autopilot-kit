// What an update says about the files in its way: the causes it refuses with, and the lines and records of the files it replaced.

import { Refusal } from '../git.mjs';

/** A cause of a refusal that is a kit file edited or removed in the project. */
class KitFileChanged extends String {}

export const isKitFileChanged = (cause) => cause instanceof KitFileChanged;

/** A refusal over files in the way: `inTheWay` lists them and `canReplace` says whether the user's permission lifts it. */
class InTheWay extends Refusal {
  constructor(causes, inTheWay, canReplace) {
    super(causes);
    this.inTheWay = inTheWay;
    this.canReplace = canReplace;
  }
}

const notAFile = (path) => `${path} is a folder or lies under a file in the project`;
export const ownedCause = (path) => `the kit ships ${path}, which the project owns`;
export const linkCause = (path, link) => `${path} lies behind the symlink ${link} in the project`;

const FOUND = {
  'project-owned': ({ path }) => ownedCause(path),
  edited: ({ path }) => new KitFileChanged(`${path} of the kit was edited in the project: its hash differs from the lock`),
  removed: ({ path }) => new KitFileChanged(`${path} of the kit was removed in the project`),
  'already-there': ({ path, folder }) => (folder ? notAFile(path) : `${path} is new in the kit and already a file of the project`),
};

const BLOCKED = {
  'project-owned': ({ path }) => ownedCause(path),
  'not-a-file': ({ path }) => notAFile(path),
  symlink: ({ path, link }) => linkCause(path, link),
  uncommitted: ({ path }) => `${path} has changes git does not hold: commit them first, then run the update again`,
};

const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const listed = ({ path, kind, blockedBy, outcome }) => ({ path, kind, blockedBy, outcome });

/** The entries the user is asked about: those whose bytes no tag of the kit shipped. */
export const askedAbout = (entries) => entries.filter((entry) => !entry.shippedIn);

/** Refuses over `others`, over every file `found` in the way the user is asked about without the permission, and over each entry it does not cover with it. */
export function refuseInTheWay({ found, entries, others, allowed }) {
  const asked = askedAbout(entries);
  const paths = new Set(asked.map(({ path }) => path));
  const blocked = asked.filter((entry) => entry.blockedBy);
  const causes = [...(allowed ? blocked.map((entry) => BLOCKED[entry.blockedBy](entry)) : found.filter(({ path }) => paths.has(path)).map((item) => FOUND[item.kind](item))), ...others];
  if (causes.length === 0) return;
  throw new InTheWay(causes, asked.map(listed).sort(byPath), asked.length > 0 && blocked.length === 0 && others.length === 0);
}

/** The records of the files in the way an update replaces, puts back or removes, in path order. */
export const replacedOf = (entries) => entries.filter((entry) => entry.outcome !== 'none').sort(byPath).map(({ path, kind, outcome, shippedIn }) => ({ path, kind, outcome, because: shippedIn ? 'shipped' : 'allowed', shippedIn }));

const DONE = { replaced: 'replaced', 'put-back': 'put back', removed: 'removed' };
const WAS = { edited: 'edited in the project', removed: 'removed in the project', 'already-there': 'already in the project' };

export const replacedLines = (replaced) => replaced.map(({ path, kind, outcome, shippedIn }) => `${DONE[outcome]} ${path} (${shippedIn ? `equals what ${shippedIn} shipped` : WAS[kind]})`);
