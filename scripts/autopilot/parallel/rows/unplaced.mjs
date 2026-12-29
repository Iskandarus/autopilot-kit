// Lists the open issues of this repository on the project board that have no roadmap row, with what is needed to place them; the body `issue N` would hold is left out.

import { config } from '../../config/active.mjs';
import { authorJudge } from '../../issues/authors.mjs';
import { holdOf } from '../../issues/release.mjs';
import { noTaskQuestions } from '../../owner/questions/open.mjs';
import { tryRead } from '../../service/state.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { issueRead } from '../issues.mjs';
import { relativesOf } from '../links/children.mjs';
import { noCard } from '../links/no-card.mjs';
import { STATUS, boardItems } from '../project.mjs';
import { stepOf } from '../tasks.mjs';
import { openNumbers } from '../waits/recorded.mjs';
import { filesOf, markWaits, readBlockers } from './conflicts.mjs';
import { isPlainParent } from './parent.mjs';

const FINISHED = [STATUS.done, STATUS.cancelled];
const PLACED = 'placed';
export const firstLine = (error) => error.message.trim().replace(/\s+/g, ' ').slice(0, 300);

export const rowStatusOf = (status) => stepOf(status) ?? 'backlog';

function skipReason(item, placed) {
  const content = item.content ?? {};
  if (content.type === 'DraftIssue') return 'draft';
  if (content.type !== 'Issue') return 'not-issue';
  if (content.repository && content.repository !== config().repository) return 'other-repository';
  if (placed.has(content.number)) return PLACED;
  return FINISHED.includes(item.status) ? 'finished' : null;
}

function listed(root, item, { questions, judge, warnings }) {
  const { number } = item.content;
  const status = item.status ?? '';
  const issue = issueRead(root, number);
  if (!issue.open) return { skip: 'closed' };
  if (questions.has(number) && (status === STATUS.owner || questions.get(number).asked === false)) return { skip: 'question' };
  const { author, association } = issue;
  const hold = holdOf(root, judge, number, issue);
  if (hold.warning) warnings.push(hold.warning);
  const body = hold.held ? '' : item.content.body ?? issue.body;
  let relatives = { parent: null, openChildren: [] };
  try {
    relatives = relativesOf(root, number);
  } catch (error) {
    warnings.push(`sub-issues of issue ${number} not readable: ${firstLine(error)}`);
  }
  if (isPlainParent(body, relatives.openChildren)) return { skip: 'parent' };
  const blockers = readBlockers(root, number);
  if (blockers === null) warnings.push(`dependencies of issue ${number} not readable`);
  const title = item.content.title ?? issue.title;
  const held = hold.held ? { bodyHeld: true } : {};
  const missing = { issue: number, title, author, association, body, ...held, status, rowStatus: rowStatusOf(status), labels: issue.labels, parent: relatives.parent, blockedBy: blockers && openNumbers(blockers), files: filesOf(body) ?? [] };
  markWaits(missing, blockers?.outside ?? []);
  return { missing };
}

export async function unplacedStep(context) {
  const { root, service } = context;
  let rows;
  try {
    rows = await service.roadmap();
  } catch (error) {
    return { ok: false, reason: `The roadmap is not readable: ${firstLine(error)}` };
  }
  let items;
  try {
    items = boardItems(root);
  } catch (error) {
    return { ok: false, reason: boardReadReason(root, `The project board is not readable: ${firstLine(error)}`) };
  }
  const placed = new Set(rows.map((row) => row.issue));
  const missing = [];
  const skipped = [];
  const warnings = [];
  const { value: questions = new Map(), unread } = tryRead(() => noTaskQuestions(context));
  if (unread) warnings.push(`the open questions are not readable, so one that belongs to no task may be in missing: ${unread}`);
  const judge = authorJudge(root);
  const listing = { questions, judge, warnings };
  try {
    for (const item of items) {
      const reason = skipReason(item, placed);
      const found = reason ? { skip: reason } : listed(root, item, listing);
      if (found.missing) missing.push(found.missing);
      else if (found.skip !== PLACED) skipped.push({ issue: item.content?.number ?? null, title: item.content?.title ?? '', reason: found.skip });
    }
  } catch (error) {
    return { ok: false, reason: boardReadReason(root, `An issue of the board is not readable: ${firstLine(error)}`) };
  }
  if (judge.warning()) warnings.push(judge.warning());
  const onBoard = new Set(items.filter(({ content }) => content?.type === 'Issue' && (!content.repository || content.repository === config().repository)).map(({ content }) => content.number));
  return { ok: true, missing, rows: rows.map(({ issue, position, title, status }) => ({ issue, position, title, status })), skipped, warnings, ...noCard(root, onBoard) };
}
