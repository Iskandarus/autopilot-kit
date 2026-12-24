// Names for every row of next what is to be done now, by whom and why: the first rule of its column that answers.

import { filesOf, readBlockers } from '../conflicts.mjs';
import { factsReader } from './facts.mjs';
import { toLead } from './names.mjs';
import { BLOCKED } from './rules/blocked.mjs';
import { TO_TAKE } from './rules/to-take.mjs';

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim().slice(0, 300);

function decide(rules, task, taken) {
  try {
    return rules.reduce((found, rule) => found ?? rule(task, taken), null);
  } catch (error) {
    return toLead(`its state could not be read: ${oneLine(error.message)}`);
  }
}

/** Sets `action: {name, by, reason}` on each row of `reopened`, `todo`, `backlog`, `blocked` and `inFlight`; a row given `begin` takes one of the free `places` and its files from the rows after it. */
export function nameActions(context, { reopened, todo, backlog, blocked, inFlight }, { places, read }) {
  const factsOf = factsReader(context, read);
  const taken = { places, begun: [] };
  for (const row of [...reopened, ...todo, ...backlog]) {
    const task = factsOf(row);
    row.action = decide(TO_TAKE, task, taken);
    if (row.action.name === 'begin') taken.begun.push({ issue: row.issue, files: filesOf(task.issue.body) });
  }
  for (const row of blocked) row.action = decide(BLOCKED, { ...factsOf(row), blockers: readBlockers(context.root, row.issue) });
  for (const row of inFlight) row.action = toLead('continue it at its stage');
}
