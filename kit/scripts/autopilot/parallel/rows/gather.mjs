// The rows next answers with: the roadmap brought in step with the board, sorted by what can be taken, with the groups of testers to start.

import { finishWaiting } from '../fields/board.mjs';
import { syncRows } from '../tasks.mjs';
import { testersOfNext } from '../testing/resume.mjs';
import { markRows } from './conflicts.mjs';
import { queue } from './queue.mjs';
import { readRows } from './read.mjs';

function queueOrReason(root, rows, read) {
  try {
    return { listed: queue(root, rows, read) };
  } catch (error) {
    return { reason: `The issues of the roadmap rows are not readable: ${error.message.trim().split('\n').at(-1)}` };
  }
}

async function listRows(context, boardWarnings) {
  const rows = await context.service.roadmap();
  const read = readRows(context.root, rows);
  const testers = await testersOfNext(context, rows, read);
  const current = testers.requeued ? await context.service.roadmap() : rows;
  const currentRead = testers.requeued ? readRows(context.root, current) : read;
  const { listed, reason } = queueOrReason(context.root, current, currentRead);
  if (!listed) return { ok: false, reason };
  const { changes, ...lists } = listed;
  await syncRows(context.service, changes, lists.removed);
  const warnings = [...boardWarnings, lists.warning, ...markRows(context.root, lists, currentRead)].filter(Boolean);
  return { ...lists, warning: warnings.length > 0 ? warnings.join(' ') : null, ...testers };
}

/** The lists of rows, or `ok: false` with the `reason` and no list when any read or write on the way fails; both with the `valuesLeft` on disk. */
export async function gatherRows(context) {
  let valuesLeft = {};
  try {
    const board = finishWaiting(context.root);
    if (board.valuesLeft.length > 0) valuesLeft = { valuesLeft: board.valuesLeft };
    return { ...(await listRows(context, board.warnings)), ...valuesLeft };
  } catch (error) {
    return { ok: false, reason: `The rows of the roadmap could not be gathered: ${error.message.replace(/\s+/g, ' ').slice(0, 500)}`, ...valuesLeft };
  }
}
