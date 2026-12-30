// Names for every row of next what is to be done now, by whom and why: the first rule of its column that answers.

import { STATUS } from '../../project.mjs';
import { factsReader } from './facts.mjs';
import { flightReader } from './flight/facts.mjs';
import { toLead } from './names.mjs';
import { BLOCKED } from './rules/blocked.mjs';
import { PROGRESS } from './rules/flight/progress.mjs';
import { REVIEW } from './rules/flight/review.mjs';
import { IN_TEST, READY_FOR_TEST } from './rules/flight/testing.mjs';
import { TO_TAKE } from './rules/to-take.mjs';

const TAKEN_UP = ['begin', 'design'];
const IN_FLIGHT = { [STATUS.progress]: PROGRESS, [STATUS.review]: REVIEW, [STATUS.readytest]: READY_FOR_TEST, [STATUS.test]: IN_TEST };

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();

function decide(rules, task, taken) {
  try {
    const { name, by, reason } = rules.reduce((found, rule) => found ?? rule(task, taken), null);
    return { name, by, reason: oneLine(reason).slice(0, 500) };
  } catch (error) {
    return toLead(`its state could not be read: ${oneLine(error.message).slice(0, 300)}`);
  }
}

/** Sets `action: {name, by, reason}` on the rows of `lists`: `opensBacklog` on those of `reopened` and `todo`, answering whether `backlog` is to be filled, since a place is free and none of them begins or, but for those that wait for a plan, is designed, and `nameRest` on those of `backlog`, `blocked` and `inFlight`. A row given `begin` takes one of the free `places` and its files from the rows after it, and a row in Ready for test given `test` the tester of its group; `cards()` are those in Ready for test and In test, and `byBoard` says that the columns are those of the board. */
export function actionNamer(context, { reopened, todo, backlog, blocked, inFlight }, { places, read, blockersOf, waitsOf, cards, byBoard }) {
  const factsOf = factsReader(context, { read, blockersOf, waitsOf });
  const flightOf = flightReader(context, factsOf, { read });
  const tasksInFlight = inFlight.map(flightOf);
  const flight = tasksInFlight.map(({ row, files }) => ({ issue: row.issue, files }));
  const taken = { places, flight, begun: [] };
  const nameToTake = (rows) => {
    for (const row of rows) {
      const task = factsOf(row);
      row.action = decide(TO_TAKE, task, taken);
      if (row.action.name === 'begin') taken.begun.push({ issue: row.issue, files: task.files });
    }
  };
  return {
    opensBacklog() {
      const rows = [...reopened, ...todo];
      nameToTake(rows);
      return places.free > 0 && !rows.some(({ action, unplanned }) => TAKEN_UP.includes(action.name) && !unplanned);
    },
    nameRest() {
      nameToTake(backlog);
      for (const row of blocked) row.action = decide(BLOCKED, factsOf(row));
      const testing = { cards, byBoard, testers: new Map() };
      for (const task of tasksInFlight) task.row.action = decide(IN_FLIGHT[task.row.status], task, testing);
    },
  };
}
