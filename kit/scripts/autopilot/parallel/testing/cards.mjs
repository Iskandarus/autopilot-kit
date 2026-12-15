// The testers' cards on the board: the status, Agent and Test on of each card in Ready for test or In test, and the entry of a task into the queue.

import { AGENT_FIELD, NO_AGENT, roleOfBranch } from '../agent.mjs';
import { deviceNeed, mixedLevels, readCases } from '../cases.mjs';
import { TEST_ON_FIELD, assignTestOn } from '../fields/test-on.mjs';
import { readItemSelect } from '../fields/select.mjs';
import { readProject } from '../../gh-rest/cards.mjs';
import { readRestValues } from '../card/open.mjs';
import { issueBody } from '../issues.mjs';
import { STATUS_FIELD, graphqlCard, graphqlCardOrThrow } from '../card/graphql.mjs';
import { STATUS, statusByIssue } from '../project.mjs';
import { assignAgent, moveTask } from '../tasks.mjs';
import { logEvent } from '../../run/events.mjs';
import { run } from '../../shell.mjs';
import { groupsOfTestOn, testOnOf, without } from './groups.mjs';
import { standingOf } from './verdicts.mjs';

export const TESTING = [STATUS.readytest, STATUS.test];

const NAMES = [STATUS_FIELD, AGENT_FIELD, TEST_ON_FIELD];
const TESTING_ROWS = ['readytest', 'test'];

function boardFields(root, issue, { itemId, status, archived }) {
  if (archived) return { issue, status, archived: true };
  return { issue, status, archived: false, agent: readItemSelect(root, itemId, AGENT_FIELD), testOn: readItemSelect(root, itemId, TEST_ON_FIELD) };
}

/** The card of the issue with its column, Agent and Test on, from one read through REST or, when REST does not show it, from GraphQL; null when it has no card; throws when it cannot be read. */
function cardWith(root, project, issue) {
  const rest = readRestValues(root, project, issue, NAMES);
  if (rest) return { issue, archived: rest.archived, status: rest.values[STATUS_FIELD] ?? '', agent: rest.values[AGENT_FIELD], testOn: rest.values[TEST_ON_FIELD] };
  const card = graphqlCardOrThrow(root, issue);
  return card ? boardFields(root, issue, card) : null;
}

/** Every card in Ready for test or In test with its fields, read from the whole board by GraphQL; throws when the board cannot be read. */
function wholeBoard(root) {
  return [...statusByIssue(root)].filter(([, card]) => TESTING.includes(card.status)).map(([issue, card]) => boardFields(root, issue, card));
}

async function roadmapRows(service) {
  try {
    return service ? await service.roadmap() : null;
  } catch {
    return null;
  }
}

/** The cards in Ready for test or In test: of the roadmap rows in those columns, each read through REST, or of the whole board by GraphQL when the service gives no roadmap; throws when a card cannot be read, an archived card is left out. */
export async function testCards({ root, service }) {
  const rows = await roadmapRows(service);
  if (!rows) return wholeBoard(root).filter((card) => !card.archived);
  const project = readProject(root);
  const issues = [...new Set(rows.filter((row) => TESTING_ROWS.includes(row.status)).map((row) => Number(row.issue)))];
  const cards = issues.map((issue) => {
    const card = cardWith(root, project, issue);
    if (!card) throw new Error(`issue ${issue} has no card on the project board`);
    return card;
  });
  return cards.filter((card) => !card.archived && TESTING.includes(card.status));
}

/** The cards of the rows in Ready for test or In test with their fields, from the batched read of the rows' issues. */
export function testCardsOfRows(read, rows) {
  return [...new Set(rows.map((row) => Number(row.issue)))].flatMap((issue) => {
    const card = read.issues.get(issue)?.card;
    return card && TESTING.includes(card.status) ? [{ issue, status: card.status, agent: card.agent, testOn: card.testOn }] : [];
  });
}

/** The issue's card with its column, Agent and Test on through REST, or by GraphQL when REST does not show it; null when it has none; throws when it cannot be read. */
export function readCardWith(root, issue) {
  return cardWith(root, readProject(root), Number(issue));
}

/** The issue's card with its fields as GraphQL reads it, or null when that read fails or the issue has none. */
export function cardOf(root, issue) {
  const card = graphqlCard(root, issue);
  return card ? boardFields(root, Number(issue), card) : null;
}

/** Moves the card when `step` is given and sets the fields given; answers with what each change said. */
export async function setCard(context, issue, { step, agent, testOn }) {
  const moved = step ? await moveTask(context, String(issue), step) : null;
  const answer = moved ? { board: moved.board, row: moved.row, ...(moved.agent ? { agent: moved.agent } : {}) } : {};
  if (agent) answer.agent = assignAgent(context, String(issue), agent, moved?.opened);
  if (testOn) answer.testOn = assignTestOn(context, String(issue), testOn, moved?.opened);
  return answer;
}

/** Sends a card whose every need has a counting pass to In review, with the author's role in Agent, for ready to take. */
export async function toReview(context, issue, task) {
  const role = task ? roleOfBranch(task.branch) : null;
  const set = await setCard(context, issue, { step: 'review', agent: role ?? NO_AGENT, testOn: testOnOf([]) });
  return { set, done: { status: 'review', testOn: null, agent: role, next: 'ready' } };
}

function changedPaths(task) {
  const listed = task ? run('git', ['diff', '--name-only', 'refs/remotes/origin/main...HEAD'], { cwd: task.worktree }) : null;
  return listed?.ok ? listed.stdout.split('\n').map((line) => line.trim()).filter(Boolean) : [];
}

function derivedNeed(root, issue, task) {
  try {
    const { cases } = readCases(issueBody(root, issue));
    const mixed = mixedLevels(cases);
    if (mixed) return { refusal: `Issue ${issue} lists ${mixed.join(' and ')} cases: a task is tested in the browser or on a device, not both. Split the task or strike one level, then call status readytest again.` };
    const need = deviceNeed(cases, changedPaths(task));
    if (need === 'Browser' && groupsOfTestOn(need).length === 0) return { refusal: `Issue ${issue} lists a device-browser case, but this project names no browser group in testers.` };
    return { need };
  } catch {
    return { need: null };
  }
}

/** The status step into Ready for test: logs what the task needs, which the flag names or the device cases and the changed paths give, and sets Test on to what no counting pass covers. */
export async function queueForTest(context, issue, flagged) {
  const { root } = context;
  const before = standingOf(root, issue);
  const derived = flagged === null ? derivedNeed(root, issue, before.task) : { need: flagged };
  if (derived.refusal) return { ok: false, reason: derived.refusal };
  const { need } = derived;
  const needs = need === null ? null : groupsOfTestOn(need);
  if (needs) logEvent(root, 'test_queue', { issue: Number(issue), needs });
  const left = needs ? without(needs, before.passed) : null;
  if (needs?.length > 0 && left.length === 0) {
    const { set, done } = await toReview(context, issue, before.task);
    return { ok: set.board, row: set.row, ...done };
  }
  const moved = await moveTask(context, String(issue), 'readytest');
  const answer = { ok: moved.board, row: moved.row, ...(moved.agent ? { agent: moved.agent } : {}) };
  return left ? { ...answer, testOn: assignTestOn(context, String(issue), testOnOf(left), moved.opened) } : answer;
}
