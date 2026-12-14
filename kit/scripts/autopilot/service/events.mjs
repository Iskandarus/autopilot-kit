// What the owner did in the bot, read from the service as events: each is carried out, noted in the state file and only then acknowledged, so a failed acknowledgement repeats its report and not its work.

import { cleanTree } from '../gates.mjs';
import { settleQuestion } from '../owner/questions/open.mjs';
import { setThreshold } from '../parallel/limits.mjs';
import { REOPENED_LABEL, addLabel, closingPullRequest, commentOnce, issueState } from '../parallel/issues.mjs';
import { finishTask, moveTaskOrFail } from '../parallel/tasks.mjs';
import { closeWorktree } from '../parallel/worktrees.mjs';
import { markTask } from '../leftovers/marks.mjs';
import { logEvent } from '../run/events.mjs';
import { run } from '../shell.mjs';
import { clearPostedOf, handedOverFrom, keep, requestStop, setHandedOverFrom, tryRead, updateState } from './state.mjs';
import { readCarried, setCarried } from './state/carried.mjs';
import { dropAnswered } from './state/questions.mjs';

export const DECIDE = 'If this answer holds beyond its task, add it to the decisions files with decide (--for the roles it concerns) in one short line before going on.';

/** Fast-forwards the main folder to `origin/main`; false, with the folder as it is, when it is off main, not clean or refused by git. */
export function pullMain(root) {
  const branch = run('git', ['branch', '--show-current'], { cwd: root });
  if (!branch.ok || branch.stdout.trim() !== 'main' || !cleanTree(root)) return false;
  return run('git', ['pull', '--ff-only'], { cwd: root }).ok;
}

async function keepOpen(context, event, issue) {
  const step = handedOverFrom(context.stateDir, issue, context.stateLock) === 'blocked' ? 'blocked' : 'todo';
  await moveTaskOrFail(context, issue, step);
  commentOnce(context.root, issue, `PR #${event.pr} is merged, and the issue stays open for the rest of its work.`, `event ${event.id}`);
  return { stillOpen: true, status: step };
}

async function settle(context, event, issue, pull) {
  if (!pull.issues.includes(issue) && issueState(context.root, issue).open) return keepOpen(context, event, issue);
  const { agent } = await finishTask(context, issue);
  setHandedOverFrom(context.stateDir, issue, null, context.stateLock);
  const ledger = markTask(issue, { lock: context.ledgerLock });
  return agent.ok ? { ledger } : { agent, ledger };
}

async function merge(context, event, report) {
  const { ok, refusal, reason, sha } = event.data;
  if (event.issue) clearPostedOf(context.stateDir, event.issue, context.stateLock);
  if (!ok && refusal !== 'merged') {
    report.notMerged.push({ pr: event.pr, issue: event.issue, refusal, reason });
    return;
  }
  const pull = closingPullRequest(context.root, event.pr);
  const issue = event.issue ?? pull.issues[0] ?? null;
  const pulled = pullMain(context.root);
  const stuck = pull.branch ? closeWorktree(context.root, pull.branch) : null;
  const settled = issue ? await settle(context, event, issue, pull) : {};
  if (issue) logEvent(context.root, 'merged', { issue, pr: event.pr });
  report.merged.push({ pr: event.pr, issue, sha: sha ?? null, pulled, ...(stuck ? { worktreeNotRemoved: stuck } : {}), ...settled, ...(ok ? {} : { mergedBefore: true }) });
}

async function sendBack(context, event) {
  clearPostedOf(context.stateDir, event.issue, context.stateLock);
  addLabel(context.root, event.issue, REOPENED_LABEL);
  await moveTaskOrFail(context, event.issue, 'todo');
  commentOnce(context.root, event.issue, `Owner: send back (in Russian):\n\n${event.data.text}`, `event ${event.id}`);
  logEvent(context.root, 'sent_back', { issue: event.issue });
}

async function answer(context, event, report) {
  const typed = event.data.kind ? event.data.kind === 'text' : (event.data.option ?? null) === null;
  const settled = settleQuestion(context.root, { issue: event.issue, id: event.id, pressed: typed ? null : event.data.text });
  const words = clearPostedOf(context.stateDir, event.issue, context.stateLock, settled);
  await moveTaskOrFail(context, event.issue, 'todo');
  const heading = typed ? "Owner's answer (in Russian):" : "Owner's answer:";
  commentOnce(context.root, event.issue, `${heading}\n\n${event.data.text}`, `event ${event.id}`);
  logEvent(context.root, 'answered', { issue: event.issue });
  report.answered.push({ issue: event.issue, answer: event.data.text, ...words, decide: DECIDE });
}

async function skip(context, event, report) {
  if (event.issue) clearPostedOf(context.stateDir, event.issue, context.stateLock);
  report.skipped.push({ issue: event.issue, pr: event.pr });
}

async function note(context, event, report) {
  if (event.issue) commentOnce(context.root, event.issue, `Owner's note (in Russian):\n\n${event.data.text}`, `event ${event.id}`);
  report.notes.push({ at: event.at, issue: event.issue, text: event.data.text });
}

async function stop(context, event) {
  requestStop(context.stateDir, event.data.mode);
}

async function limit(context, event) {
  setThreshold(event.data.percent, event.data.window ?? null);
}

const HANDLERS = { merge, send_back: sendBack, answer, skip, note, stop, limit };

const LISTS = ['notes', 'merged', 'notMerged', 'answered', 'skipped'];

const emptyLists = () => Object.fromEntries(LISTS.map((name) => [name, []]));

const keyOf = ({ id }) => String(id);

const isOf = (entry, event) => entry !== undefined && event !== undefined && entry.kind === event.kind && entry.at === event.at;

function listEntry(report, { reports, reported }) {
  for (const name of LISTS) report[name].push(...(reports[name] ?? []).map((item) => (reported ? { ...item, again: true } : item)));
}

function listGone({ report, carried, closing }, pending) {
  const offered = new Map(pending.map((event) => [keyOf(event), event]));
  for (const [key, entry] of carried) {
    if (isOf(entry, offered.get(key))) continue;
    if (!entry.reported) listEntry(report, entry);
    closing.set(key, null);
  }
}

const keptEntry = ({ carried }, event) => (isOf(carried.get(keyOf(event)), event) ? carried.get(keyOf(event)) : null);

async function handle(context, event, step) {
  const handler = HANDLERS[event.kind];
  if (!handler) throw new Error(`Unknown event kind "${event.kind}".`);
  const lists = emptyLists();
  await handler(context, event, lists);
  const entry = { kind: event.kind, at: event.at, reports: Object.fromEntries(Object.entries(lists).filter(([, items]) => items.length > 0)) };
  if (step.keepsEntries) {
    const { stateNotKept } = keep(() => updateState(context.stateDir, (data) => setCarried(data, new Map([[keyOf(event), entry]])), context.stateLock));
    step.keepsEntries = stateNotKept === undefined;
  }
  return entry;
}

async function carryOut(context, event, step) {
  let carriedOut = {};
  try {
    const entry = keptEntry(step, event) ?? await handle(context, event, step);
    carriedOut = { carriedOut: true };
    listEntry(step.report, entry);
    step.closing.set(keyOf(event), { ...entry, reported: true });
    await context.service.ack(event.id);
    step.closing.set(keyOf(event), null);
    step.unacknowledged.delete(event.id);
  } catch (error) {
    step.report.failed.push({ id: event.id, kind: event.kind, issue: event.issue ?? null, reason: error.message.replace(/\s+/g, ' ').slice(0, 300), ...carriedOut });
  }
}

/** Carries out and acknowledges the owner's events, only a stop or one carried out before once the state cannot be read or the waits are used up, and answers `{owner, settle}`: the report with the rest in `notReached`, and `settle(answer)`, the closing write for the very end of the step, with `stateNotKept` in the answer when it failed. */
export async function handleEvents(context) {
  const pending = await context.service.pendingEvents();
  const { value: carried = new Map(), unread } = tryRead(() => readCarried(context.stateDir, context.stateLock));
  const step = { report: { ...emptyLists(), failed: [] }, carried, closing: new Map(), keepsEntries: unread === undefined, unacknowledged: new Set(pending.map(({ id }) => id)) };
  listGone(step, pending);
  let lastSeen = 0;
  const notReached = [];
  for (const event of pending) {
    const inReach = unread === undefined && context.canWait();
    if (inReach || event.kind === 'stop' || keptEntry(step, event)) await carryOut(context, event, step);
    else notReached.push({ id: event.id, kind: event.kind, issue: event.issue ?? null });
    if (inReach) lastSeen = Math.max(lastSeen, event.id);
  }
  const close = (data) => {
    data.lastSeen = Math.max(data.lastSeen, lastSeen);
    dropAnswered(data, step.unacknowledged);
    setCarried(data, step.closing);
  };
  return {
    owner: { ...step.report, ...(notReached.length > 0 ? { notReached } : {}), ...(unread ? { stateNotKept: unread } : {}) },
    settle: (answer) => ({ ...answer, ...keep(() => updateState(context.stateDir, close, context.stateLock)) }),
  };
}

export async function dropOldStops(context) {
  let dropped = 0;
  for (const event of await context.service.pendingEvents()) {
    if (event.kind !== 'stop') continue;
    await context.service.ack(event.id);
    dropped += 1;
  }
  return dropped;
}
