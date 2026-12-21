// What the owner did in the bot, read from the service as events: each is carried out, noted in the state file and only then acknowledged, so a failed acknowledgement repeats its report and not its work.

import { DECIDE, takePress } from '../owner/questions/answer.mjs';
import { takeAgreement, takeDecline } from '../owner/plan/card.mjs';
import { setThreshold } from '../parallel/limits.mjs';
import { REOPENED_LABEL, addLabel, closingPullRequest, commentOnce, issueState } from '../parallel/issues.mjs';
import { readCardOrThrow } from '../parallel/card/open.mjs';
import { pullRead } from '../gh-rest/pulls.mjs';
import { addSentBackRow, reopenSentBack } from '../parallel/finish/sent-back.mjs';
import { closedKeys, logMerged, tidyFolders } from '../parallel/finish/tidy.mjs';
import { closeOthers } from '../parallel/finish/also-closed.mjs';
import { unmergedWork } from '../parallel/finish/unmerged.mjs';
import { finishTask, moveTaskOrFail, stepOf } from '../parallel/tasks.mjs';
import { markTask } from '../leftovers/marks.mjs';
import { logEvent, logOwnerEvent } from '../run/events.mjs';
import { clearPostedOf, handedOverFrom, keep, requestStop, setHandedOverFrom, tryRead, updateState } from './state.mjs';
import { mergeKey, readCarried, setCarried } from './state/carried.mjs';
import { dropAnswered } from './state/questions.mjs';
import { dropSentBack, keepSentBack, keptSentBack } from './state/sent-back.mjs';

export { DECIDE };

const unarchivedOf = ({ cardUnarchived }) => (cardUnarchived ? { cardUnarchived } : {});

async function keepOpen(context, event, issue) {
  const step = handedOverFrom(context.stateDir, issue, context.stateLock) === 'blocked' ? 'blocked' : 'todo';
  const moved = await moveTaskOrFail(context, issue, step);
  commentOnce(context.root, issue, `PR #${event.pr} is merged, and the issue stays open for the rest of its work.`, `event ${event.id}`);
  return { stillOpen: true, status: step, ...unarchivedOf(moved) };
}

async function settle(context, event, { issue, stillOpen }) {
  if (stillOpen) return keepOpen(context, event, issue);
  const finished = await finishTask(context, issue);
  setHandedOverFrom(context.stateDir, issue, null, context.stateLock);
  return closedKeys(finished, markTask(issue, { lock: context.ledgerLock }));
}

/** The pull request, the issue of the merge, whether it stays open and, for a press after the merge, whether the issue it closes was opened again since, and `closes`, the issues the pull request closes, read by GraphQL only for an open issue or none named. */
function readMerge({ root }, { pr, issue }, late) {
  const pull = pullRead(root, pr);
  if (issue && !issueState(root, issue).open) return { pull, issue, stillOpen: false };
  const closes = closingPullRequest(root, pr).issues;
  const taskIssue = issue ?? closes[0] ?? null;
  const closesIt = taskIssue !== null && closes.includes(taskIssue);
  const reopened = late && closesIt && (Boolean(issue) || issueState(root, taskIssue).open);
  return { pull, issue: taskIssue, stillOpen: taskIssue !== null && !closesIt, reopened, closes };
}

const stepNow = ({ root }, issue) => stepOf(readCardOrThrow(root, issue)?.status ?? '');

const workLeft = ({ root }, { pr }, { branch, head }) => unmergedWork(root, branch, { pr, head: () => head });

async function merge(context, event, report) {
  const { ok, refusal, reason, sha } = event.data;
  if (!ok && refusal !== 'merged') {
    if (event.issue) clearPostedOf(context.stateDir, event.issue, context.stateLock);
    report.notMerged.push({ pr: event.pr, issue: event.issue, refusal, reason });
    return;
  }
  const read = readMerge(context, event, !ok);
  const { issue } = read;
  if (read.reopened) {
    report.merged.push({ pr: event.pr, issue, sha: null, stillOpen: true, status: stepNow(context, issue), mergedBefore: true });
    return;
  }
  if (event.issue) clearPostedOf(context.stateDir, event.issue, context.stateLock);
  const folders = tidyFolders(context.root, read.pull.branch, ok ? undefined : () => workLeft(context, event, read.pull));
  const settled = issue ? { ...await settle(context, event, read), ...closeOthers(context, { pr: event.pr, issue, body: read.pull.body, closes: read.closes }) } : {};
  if (issue) logOwnerEvent(() => logMerged(context.root, issue, event.pr), `merged event of issue ${issue} (PR ${event.pr})`, 'The merge is acknowledged all the same; the figures of the run miss it.');
  report.merged.push({ pr: event.pr, issue, sha: sha ?? null, ...folders, ...settled, ...(ok ? {} : { mergedBefore: true }) });
}

async function sendBack(context, event, report) {
  const kept = clearPostedOf(context.stateDir, event.issue, context.stateLock, (data) => keptSentBack(data, event));
  const keep = (entry) => keepSentBack(context.stateDir, event, entry, context.stateLock);
  const { merged, closedBy } = reopenSentBack(context, event, { merged: kept, keep });
  if (closedBy) {
    report.sentBack.push({ issue: event.issue, pr: event.pr, closedBy });
    return;
  }
  addLabel(context.root, event.issue, REOPENED_LABEL);
  const moved = await moveTaskOrFail(context, event.issue, 'todo');
  if (!moved.row) await addSentBackRow(context, event.issue);
  if (merged) report.merged.push({ ...merged, ...unarchivedOf(moved) });
  else report.sentBack.push({ issue: event.issue, pr: event.pr ?? null, ...unarchivedOf(moved) });
  logOwnerEvent(() => logEvent(context.root, 'sent_back', { issue: event.issue }), `sent_back event of issue ${event.issue}`, 'The send back is acknowledged all the same; the figures of the run miss it.');
}

async function answer(context, event, report) {
  report.answered.push(await takePress(context, event));
}

async function skip(context, event, report) {
  if (event.issue) clearPostedOf(context.stateDir, event.issue, context.stateLock);
  report.skipped.push({ issue: event.issue, pr: event.pr });
  logOwnerEvent(() => logEvent(context.root, 'skipped', { ...(event.issue ? { issue: event.issue } : {}), pr: event.pr }), `skipped event of PR ${event.pr}`, 'The skip is acknowledged all the same; the figures of the run miss it.');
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

async function planAgreed(context, event, report) {
  report.plansAgreed.push(await takeAgreement(context, event));
}

async function planDeclined(context, event, report) {
  report.plansDeclined.push(takeDecline(context, event));
}

const HANDLERS = { merge, send_back: sendBack, answer, skip, note, stop, limit, plan_agreed: planAgreed, plan_declined: planDeclined };

const LISTS = ['notes', 'merged', 'notMerged', 'answered', 'skipped', 'sentBack', 'plansAgreed', 'plansDeclined'];

const ONLY_WHEN_ANY = ['sentBack', 'plansAgreed', 'plansDeclined'];

const emptyLists = () => Object.fromEntries(LISTS.map((name) => [name, []]));

const withoutEmptyOptional = (lists) => Object.fromEntries(Object.entries(lists).filter(([name, items]) => !ONLY_WHEN_ANY.includes(name) || items.length > 0));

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

const oncePerPull = (merged) => merged.filter((entry) => !entry.onGitHub || !merged.some(({ pr, onGitHub }) => pr === entry.pr && !onGitHub));

const TAKES_MERGED = ['merge', 'send_back'];

function mergesLeftOf(pending, { failed }, notReached) {
  const left = new Set([...failed.filter(({ carriedOut }) => !carriedOut), ...notReached].map(({ id }) => id));
  return pending.filter(({ kind, id }) => TAKES_MERGED.includes(kind) && left.has(id)).map(({ issue, pr }) => ({ issue, pr }));
}

/** Carries out and acknowledges the owner's events, only a stop or one carried out before once the state cannot be read or the waits are used up, and answers `{owner, mergesLeft, settle}`: the report with the rest in `notReached`, the `{issue, pr}` of the merges and the send backs still to carry out, and `settle(answer)`, the closing write for the very end of the step, which settles the merges on GitHub the answer names too, with `stateNotKept` in the answer when it failed. */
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
  step.report.merged = oncePerPull(step.report.merged);
  const close = (data) => {
    data.lastSeen = Math.max(data.lastSeen, lastSeen);
    dropAnswered(data, step.unacknowledged);
    dropSentBack(data, step.unacknowledged);
    setCarried(data, step.closing);
  };
  return {
    owner: { ...withoutEmptyOptional(step.report), ...(notReached.length > 0 ? { notReached } : {}), ...(unread ? { stateNotKept: unread } : {}) },
    mergesLeft: mergesLeftOf(pending, step.report, notReached),
    settle: (answer) => {
      for (const { pr } of answer.merged.filter(({ onGitHub }) => onGitHub)) step.closing.set(mergeKey(pr), null);
      return { ...answer, ...keep(() => updateState(context.stateDir, close, context.stateLock)) };
    },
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
