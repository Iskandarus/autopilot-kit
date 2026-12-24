// The rules of a row that could start (Reopened, Todo and Backlog), in their order: the first that answers decides.

import { capHolds, roundUnused, roundsOf } from '../../../../shift/rounds.mjs';
import { agentOptions } from '../../../agent.mjs';
import { groupsOfAgent } from '../../../testing/groups.mjs';
import { filesOf, overlapsOf } from '../../conflicts.mjs';
import { namesOnlySubissues } from '../../parent.mjs';
import { hasCases, hasSlug, isSmall, roleFor } from '../body.mjs';
import { REVIEWER, TEST_DESIGNER, ask, begin, block, design, toLead, waitFor } from '../names.mjs';
import { openQuestion, unreadIssue } from './shared.mjs';

const unreadBlockers = ({ row }) => (row.blockedBy ? null : toLead('the dependencies are not readable'));

const openBlocker = ({ row }) => (row.blockedBy.length > 0 ? block(`blocked by the open ${row.blockedBy.join(', ')}`) : null);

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

function unknownFiles({ issue }) {
  const files = filesOf(issue.body);
  if (files === null) return toLead('it has no Files / modules, so what it overlaps is not known');
  return files.length === 0 ? toLead('its Files / modules name no path in a folder, so what it overlaps is not known') : null;
}

const sharedWith = (overlaps, what) => overlaps.map(({ issue, files }) => `shares ${files.join(', ')} with ${issue}, ${what}`).join('; ');

const overlapInFlight = ({ row }) => (row.overlaps?.length > 0 ? waitFor(null, sharedWith(row.overlaps, 'in flight')) : null);

function overlapWithBegun({ issue }, { begun }) {
  const overlaps = overlapsOf(filesOf(issue.body), begun);
  return overlaps.length > 0 ? waitFor(null, sharedWith(overlaps, 'which begins first')) : null;
}

const onlySubissues = ({ issue }) => (namesOnlySubissues(issue.body) ? toLead('its only criterion names its sub-issues') : null);

function spentRounds({ row, journal: { events } }) {
  if (!capHolds(events, row.issue) || roundUnused(events, row.issue)) return null;
  return ask(`it has had ${roundsOf(events, row.issue).length} rounds and the owner has not acted since the last`);
}

function noPlace(task, { places, begun }) {
  if (begun.length < places.free) return null;
  const above = begun.length > 0 ? `, ${begun.length} by rows above` : '';
  return waitFor(null, `no free place: ${places.held + begun.length} taken${above}, the limit is ${places.atOnce}`);
}

function toDesign({ issue: { body } }) {
  if (isSmall(body)) return null;
  const lacks = [...(hasCases(body) ? [] : ['no test cases']), ...(hasSlug(body) ? [] : ['no Slug line'])];
  return lacks.length > 0 ? design(`it has ${lacks.join(' and ')} and is not small`) : null;
}

function noRole({ issue }) {
  const { lack } = roleFor(issue.body);
  return lack ? toLead(lack) : null;
}

function toBegin({ issue: { body } }) {
  const slug = hasSlug(body) ? [] : ['write its Slug line first'];
  const cases = hasCases(body) ? [] : ['it is small, so its author writes the cases first'];
  return begin(roleFor(body).role, ['nothing stands in its way', ...slug, ...cases].join('; '));
}

export const TO_TAKE = [unreadIssue, unreadBlockers, openBlocker, openQuestion, agentAtWork, unknownFiles, overlapInFlight, overlapWithBegun, onlySubissues, spentRounds, noPlace, toDesign, noRole, toBegin];
