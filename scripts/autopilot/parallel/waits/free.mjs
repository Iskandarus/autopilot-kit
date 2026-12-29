// Puts a task back from Blocked into Todo once all its lines and its recorded blockers name is done: its card and its row, a comment that says why, then its lines marked as past.

import { createHash } from 'node:crypto';
import { authorJudge, authorOf } from '../../issues/authors.mjs';
import { columnOf, openCard } from '../card/open.mjs';
import { reasonOf } from '../card/write.mjs';
import { resetAtText } from '../graphql-limit/local-time.mjs';
import { REOPENED_LABEL, commentOnce } from '../issues.mjs';
import { STATUS, trySetStatus } from '../project.mjs';
import { isOf, unanswered } from '../rows/action/facts.mjs';
import { KEEPS_BLOCKED } from '../rows/action/rules/blocked.mjs';
import { markWaits } from '../rows/conflicts.mjs';
import { readIssue } from '../rows/read.mjs';
import { setRow } from '../tasks.mjs';
import { pastCount } from './lines.mjs';
import { markPast } from './record.mjs';
import { withRecorded } from './recorded.mjs';

const nameOf = ({ link, until }) => link ?? until;
const sentenceOf = ({ link, until }) => (link === undefined ? `${resetAtText(until)} has come.` : `${link} is closed as completed.`);

/** Moves the card out of Blocked, and answers why it did not move or null. */
function cardStays(root, number) {
  try {
    const { card, ...opened } = openCard(root, number);
    if (opened.error) throw opened.error;
    if (!card) return 'its card could not be read';
    if (card.archived) return 'its card is archived';
    if (columnOf(root, card) !== STATUS.blocked) return 'its card has left Blocked';
    return trySetStatus(root, number, STATUS.todo, { card, ...opened }) ? null : 'its card did not move';
  } catch (error) {
    return `its card could not be read: ${reasonOf(error)}`;
  }
}

/** The mark of one move: the same for a move cut before its lines were marked as past, another for a later wait for the same thing. */
function markOf(waits, body) {
  const names = waits.map(nameOf).sort();
  return `freed ${createHash('sha256').update(JSON.stringify([names, pastCount(body)])).digest('hex').slice(0, 12)}`;
}

function explain(root, number, why, mark) {
  const judge = authorJudge(root);
  try {
    commentOnce(root, number, `Moved from Blocked to Todo: ${why}`, mark, (comment) => judge.trusts(authorOf(comment)));
    return null;
  } catch (error) {
    return `issue ${number} was moved to Todo, but the comment that says why was not posted: ${reasonOf(error)}`;
  }
}

function endWaits(root, number, waits) {
  const { ok, reason } = markPast(root, number, waits.map(nameOf));
  return ok ? null : `issue ${number} was moved to Todo, but its lines still say Blocked: ${reason}`;
}

/** Why the task stays in Blocked with every wait of its lines done, as an action, or null. */
function keptBy(context, row, { issue, waits, blockersOf }) {
  const questions = unanswered(context);
  const task = { issue, row, questions: questions && questions.filter(isOf(row.issue)), blockers: () => blockersOf(row.issue), lines: () => waits, waits: () => withRecorded(waits, blockersOf(row.issue)) };
  return KEEPS_BLOCKED.reduce((found, rule) => found ?? rule(task), null);
}

function putInOrder(list, row, positions) {
  const after = list.findIndex(({ issue }) => positions.indexOf(issue) > positions.indexOf(row.issue));
  list.splice(after === -1 ? list.length : after, 0, { ...row, status: STATUS.todo });
}

/** Marks the rows of `blocked` with `waitsFor`, frees each whose waits are all done, into `freed` and the list it is taken from, in the order of `rows`, and answers the warnings; frees none while the columns are not those of the board. */
export async function freeRows(context, lists, { read, blockersOf, waitsOf, rows }, freed) {
  const { root } = context;
  const positions = rows.map(({ issue }) => issue);
  const warnings = [];
  for (const row of [...lists.blocked]) {
    const waits = waitsOf(row.issue);
    if (markWaits(row, waits) || waits.length === 0 || lists.warning) continue;
    const issue = readIssue(read, row.issue);
    const kept = keptBy(context, row, { issue, waits, blockersOf });
    const stays = kept ? (kept.by === 'lead' ? kept.reason : null) : cardStays(root, row.issue);
    if (stays) warnings.push(`issue ${row.issue} stays in Blocked though what its lines name is done: ${stays}`);
    if (kept || stays) continue;
    await setRow(context, row.issue, 'todo');
    const why = waits.map(sentenceOf).join(' ');
    freed.push({ issue: row.issue, title: row.title, why });
    lists.blocked.splice(lists.blocked.indexOf(row), 1);
    putInOrder(issue.labels.includes(REOPENED_LABEL) ? lists.reopened : lists.todo, row, positions);
    warnings.push(explain(root, row.issue, why, markOf(waits, issue.body)), endWaits(root, row.issue, waits));
  }
  return warnings.filter(Boolean);
}
