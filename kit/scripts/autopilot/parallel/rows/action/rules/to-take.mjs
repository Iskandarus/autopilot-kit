// The rules of a row that could start (Reopened, Todo and Backlog), in their order: the first that answers decides.

import { capHolds, roundUnused, roundsOf } from '../../../../shift/rounds.mjs';
import { agentOptions } from '../../../agent.mjs';
import { groupsOfAgent } from '../../../testing/groups.mjs';
import { hasCases, isSmall, onlySubissues, roleFor, slugOf } from '../body.mjs';
import { overlapsWith } from '../files.mjs';
import { REVIEWER, TEST_DESIGNER, ask, begin, block, design, toLead, waitFor } from '../names.mjs';
import { numbersOf, onHold, openAmong, openQuestion, unreadBlockers, unreadIssue } from './shared.mjs';

const SHOWS_WORK = ['round', 'begin'];

function openBlocker(task) {
  const open = openAmong(task.blockers());
  return open.length > 0 ? block(`blocked by the open ${numbersOf(open)}`) : null;
}

/** Who the journal's word for an agent names: the groups of a tester, a role or another agent, or none. */
function actorsOf(written) {
  const [name] = written.split(/\s+/);
  const groups = groupsOfAgent(name);
  if (groups.length > 0) return groups;
  return [...agentOptions(), REVIEWER, TEST_DESIGNER].includes(name) ? [name] : [];
}

function agentAtWork({ journal }) {
  if (!journal) return toLead('the run journal is not readable');
  const { agents } = journal;
  if (agents.length === 0) return null;
  const notEnded = `not ended in the run journal: ${agents.map(({ id }) => id).join(', ')}`;
  const actors = agents.map(({ role }) => actorsOf(role));
  if (actors.some((names) => names.length === 0)) return toLead(`an agent of the task whose role is not known is ${notEnded}`);
  return waitFor([...new Set(actors.flat())].join(', '), `an agent of the task is ${notEnded}`);
}

const oddJournal = ({ journal: { odd } }) => (odd.length > 0 ? toLead(`a line of State in the run journal has another form than the kit writes: ${odd[0].slice(0, 200)}`) : null);

function unknownFiles({ files }) {
  if (files === null) return toLead('it has no Files / modules, so what it overlaps is not known');
  return files.length === 0 ? toLead('its Files / modules name no file, so what it overlaps is not known') : null;
}

function overlapAmong(files, others, what) {
  const overlaps = overlapsWith(files, others.filter((other) => other.files !== null));
  if (overlaps.length === 0) return null;
  return waitFor(null, overlaps.map(({ issue, files: met }) => `shares ${met.join(', ')} with ${issue}, ${what}`).join('; '));
}

const overlapInFlight = ({ files }, { flight }) => overlapAmong(files, flight, 'in flight');

const overlapWithBegun = ({ files }, { begun }) => overlapAmong(files, begun, 'which begins first');

const subissuesAlone = ({ issue }) => (onlySubissues(issue.body) ? toLead('its only criterion names its sub-issues') : null);

/** Broken lines of the event log may be a round, its use or an act of the owner, so the rounds of a task that was worked on are not known. */
function unreadEvents({ row, journal: { events, skippedLines, eventsFile } }) {
  if (skippedLines === 0 || !events.some(({ issue, event }) => Number(issue) === Number(row.issue) && SHOWS_WORK.includes(event))) return null;
  return toLead(`${skippedLines === 1 ? 'one line' : `${skippedLines} lines`} of ${eventsFile} cannot be read, so its rounds are not known`);
}

function spentRounds({ root, row, journal: { events } }) {
  if (!capHolds(events, row.issue) || roundUnused(events, row.issue, root)) return null;
  return ask(`it has had ${roundsOf(events, row.issue).length} rounds and the owner has not acted since the last`);
}

function noPlace(task, { places, begun }) {
  if (begun.length < places.free) return null;
  const above = begun.length > 0 ? `, ${begun.length} by rows above` : '';
  return waitFor(null, `no free place: ${places.held + begun.length} taken${above}, the limit is ${places.atOnce}`);
}

function unknownFlight(task, { flight }) {
  const unread = flight.filter(({ files }) => !files || files.length === 0);
  return unread.length > 0 ? toLead(`what it shares with ${unread.map(({ issue }) => issue).join(', ')}, in flight, is not known: no file of its Files / modules can be read`) : null;
}

function oddSlug({ issue: { body } }) {
  const { odd } = slugOf(body);
  return odd ? toLead(`its Slug line has another form than \`Slug: <slug>\`: ${odd}`) : null;
}

function toDesign({ issue: { body } }) {
  if (isSmall(body)) return null;
  const lacks = [...(hasCases(body) ? [] : ['no test cases']), ...(slugOf(body).has ? [] : ['no Slug line'])];
  return lacks.length > 0 ? design(`it has ${lacks.join(' and ')} and is not small`) : null;
}

function noRole({ issue }) {
  const { lack } = roleFor(issue.body);
  return lack ? toLead(lack) : null;
}

function toBegin({ issue: { body } }) {
  const slug = slugOf(body).has ? [] : ['write its Slug line first'];
  const cases = hasCases(body) ? [] : ['it is small, so its author writes the cases first'];
  return begin(roleFor(body).role, ['nothing stands in its way', ...slug, ...cases].join('; '));
}

export const TO_TAKE = [
  unreadIssue, onHold, unreadBlockers, openBlocker, openQuestion, agentAtWork, oddJournal, unknownFiles, overlapInFlight, overlapWithBegun,
  subissuesAlone, unreadEvents, spentRounds, noPlace, unknownFlight, oddSlug, toDesign, noRole, toBegin,
];
