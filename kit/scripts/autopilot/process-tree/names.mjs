// Names the processes of a check's tree before the tree is ended, and words the line that says which were ended.

import { brief, snapshot, treeOf } from './table/processes.mjs';
import { endTree, firstLine, holdersOf } from './end.mjs';

export const LIST_BOUND_MS = 20000;
export const NAMED_MAX = 20;

export const nameOnly = ({ pid, name }) => ({ pid, name });

const ownRoot = (list, { pid, started }) => list.find((p) => p.pid === pid && !(Date.parse(p.created) > started));

/** Lists the tree under `pid` within the bound, then ends it whatever the listing did; answers `{ ended }` or `{ ended: [], unlisted }`, and with `gone` what `endLeft` needs when the root had exited by itself. */
export function endNamingTree(pid, { onWindows = process.platform === 'win32', take = snapshot, kill = endTree, now = Date.now, launched, started } = {}) {
  if (!onWindows) {
    kill(pid);
    return { ended: [{ pid, group: true }] };
  }
  const root = { pid, launched, started };
  const goneWith = (named, reached) => ({ root, goneBy: now(), named: brief(named), reached });
  let tree = [];
  let unread = {};
  const began = now();
  try {
    const list = take({ timeoutMs: LIST_BOUND_MS });
    if (now() - began > LIST_BOUND_MS) throw new Error(`the listing passed its bound of ${LIST_BOUND_MS / 1000} s`);
    const top = ownRoot(list, root);
    if (!top) return { ended: [], gone: goneWith(holdersOf(list, root), false) };
    tree = treeOf(list, top);
  } catch (error) {
    unread = { unlisted: firstLine(error) };
  }
  const { notFound, reached } = kill(pid) ?? {};
  if (notFound) return { ended: [], ...unread, gone: goneWith(tree, reached) };
  return { ended: tree.map(nameOnly), ...unread };
}

const describe = ({ pid, name, group }) => (group ? `process group ${pid}` : `${name} (${pid})`);

/** The one stderr line naming the ended processes, the first `NAMED_MAX` by pid; empty when none were ended or listed. */
export function endedLine(ended, unlisted) {
  if (unlisted) return `the processes of the tree could not be listed before it was ended: ${unlisted}\n`;
  if (!ended || ended.length === 0) return '';
  const sorted = [...ended].sort((a, b) => a.pid - b.pid);
  const names = sorted.slice(0, NAMED_MAX).map(describe);
  if (sorted.length > NAMED_MAX) names.push(`and ${sorted.length - NAMED_MAX} more`);
  return `the tree of the check was ended on its time limit: ${names.join(', ')}\n`;
}
