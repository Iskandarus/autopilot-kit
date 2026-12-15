// Adds the roadmap row of a board task at a final position, with the status of its board column.

import { config } from '../../config/active.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { isNumber } from '../links/graphql.mjs';
import { isPullRequest, issueRead } from '../issues.mjs';
import { setStatusByUrl } from '../card/graphql.mjs';
import { STATUS, boardItems } from '../project.mjs';
import { firstLine, rowStatusOf } from './unplaced.mjs';

const USAGE = 'Name the issue, its final position and the reason: place <issue> <position> "<reason>" [--card].';
const FINISHED = [STATUS.done, STATUS.cancelled];

function parse(args) {
  const withCard = args[args.length - 1] === '--card';
  const [issue, position, reason, ...extra] = withCard ? args.slice(0, -1) : args;
  if (!isNumber(issue) || !isNumber(position) || !reason?.trim() || extra.length > 0) return { reason: USAGE };
  return { issue: Number(issue), position: Number(position), why: reason.trim(), withCard };
}

const noCardRefusal = (issue) => `Issue ${issue} is not on the project board, so it gets no row.`;

function cardOf(root, issue) {
  try {
    const item = boardItems(root).find(({ content }) => content?.type === 'Issue' && content.number === issue && (!content.repository || content.repository === config().repository));
    return item ? { card: item } : { refusal: noCardRefusal(issue) };
  } catch (error) {
    return { refusal: boardReadReason(root, `The project board is not readable: ${firstLine(error)}`) };
  }
}

async function addedRow(service, row) {
  try {
    return { added: await service.addRow(row) };
  } catch (error) {
    return { refusal: `The service did not take the row: ${firstLine(error)}` };
  }
}

export async function placeStep({ root, service }, args) {
  const wanted = parse(args);
  if (wanted.reason) return { ok: false, reason: wanted.reason };
  const { issue, position, why, withCard } = wanted;
  let rows;
  try {
    rows = await service.roadmap();
  } catch (error) {
    return { ok: false, reason: `The roadmap is not readable: ${firstLine(error)}` };
  }
  const there = rows.find((row) => row.issue === issue);
  if (there) return { ok: true, issue, position: there.position, already: true };
  const { card, refusal } = cardOf(root, issue);
  const cardAdded = withCard && refusal === noCardRefusal(issue);
  if (refusal && !cardAdded) return { ok: false, reason: refusal };
  const status = card?.status ?? '';
  if (FINISHED.includes(status)) return { ok: false, reason: `The card of issue ${issue} is in ${status}, so it gets no row.` };
  try {
    if (cardAdded && isPullRequest(root, issue)) return { ok: false, reason: `Number ${issue} is a pull request, not an issue, so it gets no card and no row.` };
    const { open, url, title } = issueRead(root, issue);
    if (!open) return { ok: false, reason: `Issue ${issue} is closed, so it gets no row.` };
    if (cardAdded || status === '') setStatusByUrl(root, url, STATUS.backlog);
    const step = rowStatusOf(status === '' ? STATUS.backlog : status);
    const answer = await addedRow(service, { issue, title, position, status: step, reason: why });
    if (answer.refusal) return { ok: false, reason: answer.refusal };
    return { ok: true, issue, position, status: step, cardMoved: status === '', ...(cardAdded ? { cardAdded } : {}), already: answer.added === 'there' };
  } catch (error) {
    return { ok: false, reason: boardReadReason(root, `Issue ${issue} is not readable or its card did not move: ${firstLine(error)}`) };
  }
}
