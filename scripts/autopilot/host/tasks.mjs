// The step that tells a program hosting the sessions of a project which tasks one of them could take now and what the others wait for, after it has put into Todo those whose wait is over.

import { config } from '../config/active.mjs';
import { withStop } from '../entry/stop.mjs';
import { once } from '../gh-rest/once.mjs';
import { authorJudge } from '../issues/authors.mjs';
import { holdOf } from '../issues/release.mjs';
import { markUnplanned } from '../owner/plan/gate/rows.mjs';
import { signedInLogin } from '../owner/plan/record.mjs';
import { isHeld } from '../parallel/fields/held-values.mjs';
import { boardReadReason } from '../parallel/graphql-limit/reason.mjs';
import { HOLD_LABEL } from '../parallel/issues.mjs';
import { STATUS_FIELD } from '../parallel/project.mjs';
import { unreadBlockers } from '../parallel/rows/action/rules/shared.mjs';
import { blockersReader } from '../parallel/rows/conflicts.mjs';
import { queue } from '../parallel/rows/queue.mjs';
import { readIssue, readRows } from '../parallel/rows/read.mjs';
import { freeRows } from '../parallel/waits/free.mjs';
import { waitsOf as linesOfWaits } from '../parallel/waits/lines.mjs';
import { countOf, isLeft, openAmong } from '../parallel/waits/recorded.mjs';
import { waitsReader } from '../parallel/waits/state.mjs';
import { mainFolderRefusal } from '../solo/guard.mjs';
import { hostReason } from './step.mjs';

const REASON_SHOWN = 500;
const PLAN_WAITS = ['proposed', 'declined'];
const PLAN_UNREAD = 'in a plan the owner agreed could not be read';
const PLAN_UNREAD_LINE = new RegExp(`^whether ([\\d, ]+) (?:is|are) (${PLAN_UNREAD}: .+)$`);

const refused = (reason) => ({ ok: false, reason: hostReason(reason.replace(/\s+/g, ' ').slice(0, REASON_SHOWN)) });

const firstLine = (error) => error.message.trim().split('\n')[0];

/** Why the columns of the board are not known, or null. */
function columnsUnread(root, read) {
  if (read.refusal) return boardReadReason(root, `The project board and the issues of the roadmap rows are not readable: ${firstLine(read.refusal)}`);
  return isHeld(root, STATUS_FIELD) ? 'Some cards have lost their status until the next session puts it back' : null;
}

/** The rows with what was read of them, sorted as next sorts them with every Todo row, or the `reason` why they are not known. */
async function gathered({ root, service }, judge) {
  try {
    const rows = await service.roadmap();
    const read = readRows(root, rows);
    const reason = columnsUnread(root, read);
    return reason ? { reason } : { rows, read, lists: queue(root, rows, read, judge) };
  } catch (error) {
    return { reason: `The rows of the roadmap are not readable: ${error.message}` };
  }
}

const linkOf = ({ number }) => ({ link: `https://github.com/${config().repository}/issues/${number}`, state: 'open' });

/** Why the text of a row cannot be judged as one that may be acted on, or null; the lists of the rows to take hold no held one. */
function notTrusted({ root, judge }, { row, blocked, issue }, waits) {
  const { held, warning } = blocked ? holdOf(root, judge, row.issue, issue, issue.edit) : { held: false };
  if (held) return { problem: warning };
  return waits.length === 0 && linesOfWaits(issue.body).length > 0 ? { problem: 'whether the lines of its body count could not be read' } : null;
}

function byBlockers(blockers, blocked) {
  const unread = unreadBlockers({ blockers: () => blockers });
  if (unread) return { problem: unread.reason };
  const left = [...openAmong(blockers).map(linkOf), ...blockers.outside.filter(isLeft)];
  if (left.length > 0) return { waitsFor: left };
  return blocked && countOf(blockers) === 0 ? {} : null;
}

/** What keeps a session from taking the task now: `waitsFor`, a `problem` for the log or neither; null when nothing does. */
function keptBack(reads, task) {
  const { row, blocked, issue } = task;
  const waits = reads.waitsOf(row.issue);
  const left = waits.filter(isLeft);
  if (left.length > 0) return { waitsFor: left };
  if (issue.labels.includes(HOLD_LABEL)) return {};
  const byRecorded = () => byBlockers(reads.blockersOf(row.issue), blocked);
  if (blocked && waits.length > 0) {
    const { waitsFor, problem } = byRecorded() ?? {};
    return reads.stopped ? { waitsFor, problem } : { waitsFor };
  }
  return notTrusted(reads, task, waits) ?? byRecorded();
}

/** Why the plan of each task could not be read, by its number, as the lines of `markUnplanned` say it. */
function unreadPlans(lines) {
  const found = lines.map((line) => PLAN_UNREAD_LINE.exec(line)).filter(Boolean);
  return new Map(found.flatMap(([, numbers, why]) => numbers.split(', ').map((number) => [Number(number), `whether it is ${why}`])));
}

function byPlan(mark, why = `whether it is ${PLAN_UNREAD}`) {
  if (!mark || mark.state === 'open') return null;
  return PLAN_WAITS.includes(mark.state) ? { waitsFor: [{ ...linkOf({ number: mark.plan }), plan: mark.plan }] } : { problem: why };
}

/** What the plans of `issues`, tasks nothing else keeps back, keep from a session, by number and in the form of `keptBack`; by the rule `next` marks its rows with. */
function keptByPlans({ context, rows, read, judge, login }, issues) {
  const todo = issues.map((issue) => ({ issue }));
  const { warnings } = markUnplanned(context, { todo, backlog: [], blocked: [] }, { rows, read, judge, login });
  const unread = unreadPlans(warnings);
  return new Map(todo.map(({ issue, unplanned }) => [issue, byPlan(unplanned, unread.get(Number(issue)))]));
}

const notCounted = (issue, why) => `issue ${issue} is not counted as a task that can be taken: ${why}`;

const withNoCard = (read, { issue }) => notCounted(issue, readIssue(read, issue)?.cardUnread ? 'its card could not be read' : 'it has no card on the project board');

function tasksInOrder({ rows, read, lists }) {
  const blocked = new Set(lists.blocked.map(({ issue }) => issue));
  const listed = new Set([lists.reopened, lists.todo, lists.backlog, lists.blocked].flat().map(({ issue }) => issue));
  return rows.filter(({ issue }) => listed.has(issue)).map((row) => ({ row, blocked: blocked.has(row.issue), issue: readIssue(read, row.issue) }));
}

function sorted(reads, tasks) {
  const takeable = [];
  const waiting = [];
  const warnings = [];
  const judged = tasks.map((task) => ({ ...task.row, before: keptBack(reads, task) }));
  const plans = keptByPlans(reads, judged.filter(({ before }) => !before).map(({ issue }) => issue));
  for (const { issue, title, before } of judged) {
    const kept = before ?? plans.get(issue);
    if (!kept) takeable.push(issue);
    if (kept?.waitsFor) waiting.push({ issue, title, waitsFor: kept.waitsFor });
    if (kept?.problem) warnings.push(notCounted(issue, kept.problem));
  }
  return { takeable, waiting, warnings };
}

const nextMoment = (waiting) => waiting.flatMap(({ waitsFor }) => waitsFor).filter(({ until, state }) => until && state === 'open').map(({ until }) => until).sort()[0] ?? null;

/** `host-tasks`: frees what `next` would free, unless a stop is asked, and answers the tasks a session could take now, what the others wait for and the nearest moment among it. */
export async function hostTasksStep(context, args) {
  if (args.length > 0) return refused(`"${args[0]}" is an argument too many: host-tasks.`);
  const { root } = context;
  const away = mainFolderRefusal(root, context.stateDir, context.stateLock);
  if (away) return refused(away);
  const login = once(() => signedInLogin(root));
  const judge = authorJudge(root, login);
  const { reason, ...found } = await gathered(context, judge);
  if (reason) return refused(reason);
  const { rows, read, lists } = found;
  const waitsOf = waitsReader(root, (number) => readIssue(read, number), context.clock?.now() ?? Date.now());
  const stopped = Boolean(withStop(context, {}).stop);
  const reads = { context, root, judge, login, rows, read, blockersOf: blockersReader(root), waitsOf, stopped };
  const freed = [];
  const stuck = stopped ? [] : await freeRows(context, lists, reads, freed);
  const { takeable, waiting, warnings } = sorted(reads, tasksInOrder(found));
  const accountUnread = lists.authorWarning?.includes(judge.warning()) ? null : judge.warning();
  const noCard = lists.noCard.map((row) => withNoCard(read, row));
  return { ok: true, takeable, freed, waiting, nextUntil: nextMoment(waiting), warnings: [lists.authorWarning, accountUnread, ...noCard, ...stuck, ...warnings].filter(Boolean) };
}
