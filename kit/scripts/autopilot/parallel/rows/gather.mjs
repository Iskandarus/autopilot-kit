// The rows next answers with: the roadmap brought in step with the board, sorted by what can be taken, with the groups of testers to start.

import { config } from '../../config/active.mjs';
import { once } from '../../gh-rest/once.mjs';
import { authorJudge } from '../../issues/authors.mjs';
import { markUnplanned } from '../../owner/plan/gate/rows.mjs';
import { signedInLogin } from '../../owner/plan/record.mjs';
import { finishWaiting } from '../fields/board.mjs';
import { endMergedOnGitHub } from '../finish/on-github.mjs';
import { effectiveAtOnce } from '../places/at-once.mjs';
import { syncRows } from '../tasks.mjs';
import { testCardsOfRows } from '../testing/cards.mjs';
import { testersOfNext } from '../testing/resume.mjs';
import { freeRows } from '../waits/free.mjs';
import { withRecorded } from '../waits/recorded.mjs';
import { waitsReader } from '../waits/state.mjs';
import { actionNamer } from './action/actions.mjs';
import { blockersReader, markRows, markWaits } from './conflicts.mjs';
import { queue } from './queue.mjs';
import { readIssue, readRows } from './read.mjs';

function queueOrReason(root, rows, read, judge) {
  try {
    return { listed: queue(root, rows, read, judge) };
  } catch (error) {
    return { reason: `The issues of the roadmap rows are not readable: ${error.message.trim().split('\n').at(-1)}` };
  }
}

async function listRows(context, boardWarnings, done, { freed, ...ended }) {
  const rows = await context.service.roadmap();
  const read = readRows(context.root, rows);
  const testers = await testersOfNext(context, rows, read);
  const current = testers.requeued ? await context.service.roadmap() : rows;
  const currentRead = testers.requeued ? readRows(context.root, current) : read;
  const login = once(() => signedInLogin(context.root));
  const judge = authorJudge(context.root, login);
  const { listed, reason } = queueOrReason(context.root, current, currentRead, judge);
  if (!listed) return { ok: false, reason };
  const { changes, authorWarning, held: heldRows, ...lists } = listed;
  lists.removed = await endMergedOnGitHub(context, lists.removed, done, ended);
  await syncRows(context.service, changes, lists.removed);
  const { atOnce, source, warning: atOnceWarning } = effectiveAtOnce(context);
  const held = lists.inFlight.length;
  const places = { atOnce, source, held, free: Math.max(0, atOnce - held) };
  const waitsOf = waitsReader(context.root, (number) => readIssue(currentRead, number), context.clock?.now() ?? Date.now());
  const reads = { read: currentRead, blockersOf: blockersReader(context.root), waitsOf };
  const stuck = await freeRows(context, lists, { ...reads, rows: current }, freed);
  const plans = markUnplanned(context, lists, { rows: current, read: currentRead, judge, login });
  const accountWarning = authorWarning?.includes(judge.warning()) ? null : judge.warning();
  const namer = config().flow.next ? actionNamer(context, lists, { places, ...reads, cards: () => testCardsOfRows(currentRead, current), byBoard: !lists.warning }) : null;
  const marked = markRows(context.root, lists, { ...reads, freed, ...(namer ? { opensBacklog: namer.opensBacklog } : {}) });
  namer?.nameRest();
  for (const row of lists.blocked) markWaits(row, withRecorded(waitsOf(row.issue), reads.blockersOf.alreadyRead(row.issue)));
  const warnings = [...boardWarnings, lists.warning, authorWarning, accountWarning, ...stuck, ...plans.warnings, ...marked, atOnceWarning].filter(Boolean);
  return { ...lists, ...plans.listed, ...(heldRows.length > 0 ? { held: heldRows } : {}), places, warning: warnings.length > 0 ? warnings.join(' ') : null, ...testers };
}

/** The lists of rows, or `ok: false` with the `reason` and no list when any read or write on the way fails; both with the `valuesLeft` on disk and, in `merged` and `failed`, the tasks merged on GitHub, and in `freed` those moved out of Blocked, when any was. `done` is what the owner's events did about merges, `{merged, mergesLeft}`. */
export async function gatherRows(context, done) {
  let valuesLeft = {};
  const ended = { merged: [], failed: [] };
  const freed = [];
  const acts = () => ({ ...ended, ...(freed.length > 0 ? { freed } : {}), ...valuesLeft });
  try {
    const board = finishWaiting(context.root);
    if (board.valuesLeft.length > 0) valuesLeft = { valuesLeft: board.valuesLeft };
    return { ...(await listRows(context, board.warnings, done, { ...ended, freed })), ...acts() };
  } catch (error) {
    return { ok: false, reason: `The rows of the roadmap could not be gathered: ${error.message.replace(/\s+/g, ' ').slice(0, 500)}`, ...acts() };
  }
}
