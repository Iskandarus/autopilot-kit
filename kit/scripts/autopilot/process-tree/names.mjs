// Names the processes of a check's tree before the tree is ended, and words the line that says which were ended.

import { snapshot, treeOf } from '../relay/window/processes.mjs';
import { endTree } from './end.mjs';

export const LIST_BOUND_MS = 20000;
export const NAMED_MAX = 20;

/** Lists the tree under `pid` within the bound, then ends it whatever the listing did; answers `{ ended }` or `{ ended: [], unlisted }`. */
export function endNamingTree(pid, { onWindows = process.platform === 'win32', take = snapshot, kill = endTree, now = Date.now } = {}) {
  if (!onWindows) {
    kill(pid);
    return { ended: [{ pid, group: true }] };
  }
  let named = { ended: [] };
  const began = now();
  try {
    const list = take({ timeoutMs: LIST_BOUND_MS });
    if (now() - began > LIST_BOUND_MS) throw new Error(`the listing passed its bound of ${LIST_BOUND_MS / 1000} s`);
    const root = list.find((p) => p.pid === pid);
    named = { ended: root ? treeOf(list, root).map(({ pid: id, name }) => ({ pid: id, name })) : [] };
  } catch (error) {
    named = { ended: [], unlisted: String(error.message).split('\n')[0] };
  }
  kill(pid);
  return named;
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
