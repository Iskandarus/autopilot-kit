// The places of the limit of tasks at once: the columns whose cards hold one, and the refusal of a task begun past the limit.

import { STATUS } from '../project.mjs';
import { WORKED_ON } from '../rows/queue.mjs';
import { effectiveAtOnce } from './at-once.mjs';

export const PLACE_STEPS = Object.keys(STATUS).filter((step) => WORKED_ON.includes(STATUS[step]));

const firstLine = (error) => error.message.trim().split('\n')[0];

function holdingOf(rows, issue) {
  return rows
    .filter((row) => PLACE_STEPS.includes(row.status))
    .map((row) => ({ issue: row.issue, title: row.title, status: STATUS[row.status] }))
    .sort((a, b) => a.issue - b.issue)
    .filter((row) => row.issue !== issue);
}

const holdsPlace = (rows, issue) => rows.some((row) => row.issue === issue && PLACE_STEPS.includes(row.status));

const NOT_COUNTED = 'The service is not set up, so the tasks at work were not counted.';

/** Null when `issue` may begin, else the answer that refuses it before anything is made: the places are full, or the roadmap that counts them could not be read. */
async function placesRefusal(context, issue) {
  const number = Number(issue);
  let rows;
  try {
    rows = await context.service.roadmap();
  } catch (error) {
    return { ok: false, retry: true, reason: `The roadmap is not readable, so the tasks at work could not be counted and issue ${issue} was not begun: ${firstLine(error)}. Call begin again.` };
  }
  if (holdsPlace(rows, number)) return null;
  const { atOnce, warning } = effectiveAtOnce(context);
  const holding = holdingOf(rows, number);
  if (holding.length < atOnce) return null;
  const named = holding.map((row) => `${row.issue} (${row.status})`).join(', ');
  return { ok: false, full: true, atOnce, holding, ...(warning ? { warning } : {}), reason: `The limit of tasks at once is ${atOnce} and it is reached, so issue ${issue} was not begun and nothing changed. In work: ${named}. Begin it when one of them leaves those columns; change the limit only when the user asks.` };
}

/** Runs `begin` when the places allow it; with no service set up nothing is counted and the answer says so. */
export async function withPlaces(context, issue, begin) {
  if (!context.service?.configured) {
    const answer = await begin();
    return answer.ok ? { ...answer, warning: NOT_COUNTED } : answer;
  }
  return (await placesRefusal(context, issue)) ?? begin();
}
