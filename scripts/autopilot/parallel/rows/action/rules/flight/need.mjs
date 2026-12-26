// The rules after a pass that covers the change: what the testers still have to check of it, and `ready` when nothing is left.

import { config } from '../../../../../config/active.mjs';
import { PUSHED } from '../../../../../push/events.mjs';
import { changeOf } from '../../../../../task-diff/change.mjs';
import { isHeld } from '../../../../fields/held-values.mjs';
import { TEST_ON_FIELD } from '../../../../fields/test-on.mjs';
import { AGENT_FIELD } from '../../../../agent.mjs';
import { readCases } from '../../../../cases.mjs';
import { needFor } from '../../../../testing/cards.mjs';
import { groupsOfTestOn, qaGroups, without } from '../../../../testing/groups.mjs';
import { needsOf, patchIdOf, standingOf } from '../../../../testing/verdicts.mjs';
import { ready, testBy, toLead } from '../../names.mjs';

const NONE = { needs: [], left: [] };

const inOrder = (groups) => qaGroups().filter((group) => groups.includes(group));

export const hasTester = (group) => Object.hasOwn(config().testers, group);

/** The card of the task whose fields a rewrite of the board has not put back, or one that is not in the read of the board. */
export function unreadCard({ root, card }) {
  if ([AGENT_FIELD, TEST_ON_FIELD].some((field) => isHeld(root, field))) return toLead('the fields Agent and Test on of the cards are not put back yet, so who tests it is not known');
  return card() ? null : toLead('its card is not readable');
}

/** A Test on that names no group of the project. */
export function oddTestOn({ card }) {
  const { testOn } = card();
  return testOn && groupsOfTestOn(testOn).length === 0 ? toLead(`Test on holds ${testOn}, which names no tester group of the project`) : null;
}

/** What the change needs where no queue and no Test on recorded it: by its cases and its paths, as `status N readytest` works it out. */
function workedOut({ root, row, issue, pull }) {
  if (Object.keys(config().testers).length === 0) return NONE;
  const { need, refusal } = needFor(row.issue, readCases(issue.body).cases, changeOf(root, pull().pull.head).map(({ path }) => path));
  return refusal ? { refusal } : { left: groupsOfTestOn(need) };
}

/** Whether what the task needs is recorded for the change now: a record that it needs nothing counts only for the change it was made for. */
function needRecorded({ root, row, own, pull }) {
  const needs = needsOf(own(), row.issue);
  if (needs?.length !== 0) return needs !== null;
  const at = own().findLastIndex(({ event, needs: queued }) => event === 'test_queue' && Array.isArray(queued));
  const isPush = ({ event }) => event === PUSHED;
  if (!own().slice(at + 1).some(isPush)) return true;
  const queuedFor = own().slice(0, at).findLast(isPush);
  const current = patchIdOf(root, pull().pull.head);
  return Boolean(queuedFor) && current !== null && patchIdOf(root, queuedFor.head) === current;
}

/** The groups that still have to check the change as `{left}` with those whose fail counts as `failed`, or the `refusal` of its cases. */
function leftOf(task) {
  const { root, row, own, card } = task;
  const { testOn } = card();
  const { passed, failed, left } = standingOf(root, row.issue, { testOn, events: own() });
  const needed = testOn !== null || needRecorded(task) ? { left: [...left, ...groupsOfTestOn(testOn)] } : workedOut(task);
  return needed.refusal ? needed : { failed, left: without(inOrder([...needed.left, ...left]), passed) };
}

function mixedNeed(task) {
  const { refusal } = leftOf(task);
  return refusal ? toLead(refusal) : null;
}

function failedInReview(task) {
  const { failed } = leftOf(task);
  return failed.length > 0 ? toLead(`a fail of ${failed.join(', ')} counts for this change, though the card is in In review`) : null;
}

function noTester(task) {
  const lacking = leftOf(task).left.filter((group) => !hasTester(group));
  return lacking.length > 0 ? toLead(`${lacking.join(', ')} is still to check it, and the project has no such tester`) : null;
}

function toTest(task) {
  const { left } = leftOf(task);
  return left.length > 0 ? testBy(left, `the review passed and ${left.join(', ')} is still to check it: run status ${task.row.issue} readytest`) : null;
}

const toReady = () => ready('the review passed and nothing is left to test');

export const AFTER_PASS = [unreadCard, oddTestOn, mixedNeed, failedInReview, noTester, toTest, toReady];
