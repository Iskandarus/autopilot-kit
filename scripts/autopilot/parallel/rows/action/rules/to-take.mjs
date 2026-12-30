// The rules of a row that could start (Reopened, Todo and Backlog), in their order: the first that answers decides.

import { unplannedInShort } from '../../../../owner/plan/gate/refusal.mjs';
import { openAmong } from '../../../waits/recorded.mjs';
import { hasCases, isSmall, onlySubissues, roleFor, slugOf } from '../body.mjs';
import { overlapsWith } from '../files.mjs';
import { begin, block, design, plan, toLead, waitFor, waitForOwner } from '../names.mjs';
import { agentsAtWork, linesUnread, lostWait, numbersOf, oddJournal, onHold, openQuestion, openWaits, spentRounds, unreadBlockers, unreadIssue, unreadJournal } from './shared.mjs';

const SHOWS_WORK = ['round', 'begin'];
const SUBISSUES_ALONE = 'its only criterion names its sub-issues';

function openBlocker(task) {
  const open = openAmong(task.blockers());
  return open.length > 0 ? block(`blocked by the open ${numbersOf(open)}`) : null;
}

function openWait(task) {
  const open = openWaits(task);
  return open ? block(open) : null;
}

const agentAtWork = ({ journal: { agents } }) => agentsAtWork(agents);

/** A row that waits for a plan the owner was not asked about, declined or that cannot be read. */
function toPlan({ row: { unplanned }, issue: { body } }) {
  if (!unplanned || unplanned.state === 'proposed') return null;
  if (unplanned.code === 'unread') return toLead('whether it is in a plan the owner agreed could not be read');
  if (unplanned.state === 'declined') return toLead(`the owner declined the card of plan ${unplanned.plan}`);
  return plan(onlySubissues(body) ? SUBISSUES_ALONE : unplannedInShort(unplanned));
}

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

const subissuesAlone = ({ issue }) => (onlySubissues(issue.body) ? toLead(SUBISSUES_ALONE) : null);

/** Broken lines of the event log may be a round, its use or an act of the owner, so the rounds of a task that was worked on are not known. */
function unreadEvents({ row, journal: { events, skippedLines, eventsFile } }) {
  if (skippedLines === 0 || !events.some(({ issue, event }) => Number(issue) === Number(row.issue) && SHOWS_WORK.includes(event))) return null;
  return toLead(`${linesUnread(skippedLines, eventsFile)}, so its rounds are not known`);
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

const proposedPlan = ({ row: { unplanned } }) => (unplanned ? waitForOwner(`the card of plan ${unplanned.plan} waits for the owner`) : null);

function toBegin({ issue: { body } }) {
  const slug = slugOf(body).has ? [] : ['write its Slug line first'];
  const cases = hasCases(body) ? [] : ['it is small, so its author writes the cases first'];
  return begin(roleFor(body).role, ['nothing stands in its way', ...slug, ...cases].join('; '));
}

export const TO_TAKE = [
  unreadIssue, onHold, unreadBlockers, lostWait, openBlocker, openWait, openQuestion, unreadJournal, agentAtWork, oddJournal, toPlan, unknownFiles, overlapInFlight, overlapWithBegun,
  subissuesAlone, unreadEvents, spentRounds, noPlace, unknownFlight, oddSlug, toDesign, noRole, proposedPlan, toBegin,
];
