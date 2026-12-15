// The step `finish N --evidence-file <file>`: ends a task whose pull request did not close its issue, once its criteria are proved.
// The evidence, the close and the card go in that order, so a call cut in the middle is finished by the same call again.

import { readEvents } from '../../analyze/read/journal.mjs';
import { bodyOf, reasonOf } from '../../issues/args.mjs';
import { markTask } from '../../leftovers/marks.mjs';
import { begunTask } from '../../push/task.mjs';
import { logEvent } from '../../run/events.mjs';
import { currentJournal, eventsPathOf } from '../../run/journal.mjs';
import { keep, setHandedOverFrom } from '../../service/state.mjs';
import { AGENT_FIELD, NO_AGENT, trySetAgent } from '../agent.mjs';
import { readSelect } from '../fields/select.mjs';
import { closeIssue, commentOnce, issueRead } from '../issues.mjs';
import { STATUS, readCard } from '../project.mjs';
import { dropRow, finishTask } from '../tasks.mjs';
import { finishRefusal } from './guards.mjs';

const USAGE = 'Name the issue and its evidence: finish <issue> --evidence-file <file>.';
const NUMBER = /^[1-9]\d*$/;

function argumentsOf(args) {
  const [number, flag, file, ...rest] = args;
  if (!NUMBER.test(number ?? '') || flag !== '--evidence-file' || !file || rest.length > 0) return { reason: USAGE };
  const { text, reason } = bodyOf(file);
  return reason ? { reason } : { number: Number(number), evidence: text.trim() };
}

function ledgerAfter(context, number) {
  const kept = keep(() => setHandedOverFrom(context.stateDir, number, null, context.stateLock));
  return { ledger: markTask(number, { lock: context.ledgerLock }), ...kept };
}

async function rowGone(context, number) {
  const rows = await context.service.roadmap().catch(() => []);
  return rows.some((row) => row.issue === number) ? dropRow(context, number) : true;
}

function logMergedOnce(root, number) {
  const journal = currentJournal(root);
  const logged = journal && readEvents(eventsPathOf(journal)).events.some((event) => event.event === 'merged' && event.finish === true && Number(event.issue) === number);
  if (!logged) logEvent(root, 'merged', { issue: number, finish: true });
}

function agentCleared(root, number, card) {
  if (card.archived) return { ok: true };
  let held = true;
  try {
    held = readSelect(root, number, AGENT_FIELD) !== null;
  } catch {
    held = true;
  }
  return held ? trySetAgent(root, number, NO_AGENT) : { ok: true };
}

async function finishedAlready(context, number, card) {
  const { ledger, ...kept } = ledgerAfter(context, number);
  const agent = agentCleared(context.root, number, card);
  logMergedOnce(context.root, number);
  return { ok: true, issue: number, already: true, ...(card.archived ? { card: card.status, cardArchived: true } : {}), agent, row: await rowGone(context, number), ledger, ...kept };
}

async function work(context, number, { evidence, read, column }) {
  const { root } = context;
  const done = [];
  const refused = (error) => ({ ok: false, retry: true, reason: reasonOf(error), done });
  let commented;
  let closed = false;
  try {
    commented = commentOnce(root, number, evidence, 'finish');
    done.push('commented');
    if (read.open) {
      closeIssue(root, number);
      closed = true;
    }
    done.push('closed');
  } catch (error) {
    return refused(error);
  }
  let finished;
  try {
    finished = await finishTask(context, number);
  } catch (error) {
    return refused(error);
  }
  const { ledger, ...kept } = ledgerAfter(context, number);
  logMergedOnce(root, number);
  return { ok: true, issue: number, commented, closed, card: finished.archived ? column : 'Done', ...(finished.archived ? { cardArchived: true } : {}), agent: finished.agent, row: finished.row, ledger, ...kept };
}

export async function finishStep(context, args) {
  const given = argumentsOf(args);
  if (given.reason) return { ok: false, reason: given.reason };
  const { root } = context;
  const { number } = given;
  const read = issueRead(root, number);
  const card = readCard(root, number);
  if (!card) return { ok: false, reason: `Issue ${number} has no card that could be read, so it was not finished.` };
  const column = card.status;
  if (column === STATUS.done && !read.open) return finishedAlready(context, number, card);
  const reason = finishRefusal(root, number, { task: begunTask(root, number), read, column });
  return reason ? { ok: false, reason } : work(context, number, { evidence: given.evidence, read, column });
}
