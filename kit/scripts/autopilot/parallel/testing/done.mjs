// The test-done step records a tester's verdict, with its UX report when it has one, and moves the card on; reopen sends the triaged failures back to the author, both groups' in one round.

import { NO_AGENT } from '../agent.mjs';
import { assignTestOn } from '../fields/test-on.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { REOPENED_LABEL, addLabel, comment } from '../issues.mjs';
import { STATUS } from '../project.mjs';
import { assignAgent, moveTask } from '../tasks.mjs';
import { logEvent } from '../../run/events.mjs';
import { currentJournal, writeTaskLines } from '../../run/journal.mjs';
import { roundStep } from '../../shift/rounds.mjs';
import { readCardWith, setCard, toReview } from './cards.mjs';
import { agentOf, groupsOfAgent, qaGroups, shownTestOn, testOnOf, without } from './groups.mjs';
import { givenReport, keptAnswer, reportNeeded, splitReport } from './ux/given.mjs';
import { keepReport } from './ux/record.mjs';
import { allEvents, failedSinceReopen, latestTake, patchIdOf, standingOf, taskOf } from './verdicts.mjs';

const RESULTS = ['pass', 'fail'];
const usage = () => `Name the group, the issue and the verdict: test-done <${qaGroups().join('|')}> <issue> <${RESULTS.join('|')}> [--ux-report <file>].`;

function readCard(root, issue) {
  try {
    return { card: readCardWith(root, issue) };
  } catch (error) {
    return { reason: boardReadReason(root, `The board is not readable: ${error.message.split('\n')[0].slice(0, 300)}`) };
  }
}

function refusal(card, issue, group) {
  if (card?.status !== STATUS.test) return `Issue ${issue} is not In test (${card?.status || 'no status'}), so no verdict is recorded.`;
  if (!groupsOfAgent(card.agent).includes(group)) return `No ${group} tester is on issue ${issue}: its Agent field reads ${card.agent ?? 'nothing'}.`;
  return null;
}

function noteStanding(root, issue, { passed, failed, left }, head) {
  const journal = currentJournal(root);
  const named = (groups) => (groups.length > 0 ? groups.join(', ') : 'none');
  if (journal) writeTaskLines(journal, issue, [`- tests: passed ${named(passed)}; failed ${named(failed)}; left ${named(left)}; at ${String(head).slice(0, 7)}`]);
}

async function moveOn(context, issue, { remaining, result, standing, task }) {
  if (remaining.length > 0) {
    const agent = agentOf(remaining);
    if (result === 'fail') {
      await setCard(context, issue, { agent });
      return { status: 'test', agent, waitFor: remaining[0] };
    }
    await setCard(context, issue, { agent, testOn: testOnOf(standing.left) });
    return { status: 'test', agent, testOn: shownTestOn(testOnOf(standing.left)) };
  }
  if (standing.failed.length > 0) {
    await setCard(context, issue, { agent: NO_AGENT });
    return { status: 'test', failed: standing.failed };
  }
  if (standing.left.length > 0) {
    await setCard(context, issue, { step: 'readytest', testOn: testOnOf(standing.left) });
    return { status: 'readytest', testOn: testOnOf(standing.left) };
  }
  return (await toReview(context, issue, task)).done;
}

/** The UX report a verdict comes with as `{report}`, `{}` when it has none and needs none, or the `refusal`. */
function reportOf(task, file, verdict) {
  if (file !== null) return givenReport(task?.worktree, file, verdict);
  const refusal = verdict.result === 'pass' ? reportNeeded(task?.worktree, verdict.issue, verdict.head) : null;
  return refusal ? { refusal } : {};
}

export async function testDoneStep(context, args) {
  const { file, rest: [group, number, result, ...extra] = [], refusal: badOption } = splitReport(args);
  if (badOption) return { ok: false, reason: badOption };
  if (!qaGroups().includes(group) || !/^[1-9]\d*$/.test(number ?? '') || !RESULTS.includes(result) || extra.length > 0) return { ok: false, reason: usage() };
  const { root } = context;
  const issue = Number(number);
  const { card, reason } = readCard(root, issue);
  if (reason) return { ok: false, reason };
  const refused = refusal(card, issue, group);
  if (refused) return { ok: false, reason: refused };
  if (!currentJournal(root)) return { ok: false, reason: 'There is no run journal to keep the verdict in: run start first.' };
  const events = allEvents(root);
  const task = taskOf(root, issue);
  const head = latestTake(events, issue, group)?.head ?? task?.head ?? null;
  const verdict = { issue, group, result, head, patchId: task && head ? patchIdOf(task.worktree, head) : null };
  const { report, refusal: noReport } = reportOf(task, file, verdict);
  if (noReport) return { ok: false, reason: noReport };
  if (report) keepReport(root, group, report);
  const standing = standingOf(root, issue, { testOn: card.testOn, events: [...events, { ...verdict, event: 'qa' }] });
  logEvent(root, 'qa', { ...verdict, left: standing.left });
  noteStanding(root, issue, standing, head);
  const remaining = without(groupsOfAgent(card.agent), [group]);
  return { ok: true, issue, group, result, ...(report ? keptAnswer(group, report) : {}), ...(await moveOn(context, issue, { remaining, result, standing, task })) };
}

export async function reopenStep(context, [number, ...bugs]) {
  const { root } = context;
  const { card } = readCard(root, number);
  const on = card?.status === STATUS.test ? groupsOfAgent(card.agent) : [];
  if (on.length > 0) return { ok: false, waitFor: on[0], reason: `The ${on.join(' and ')} tester is still on issue ${number}: wait for its report and its test-done, then reopen with every report at once.` };
  const events = allEvents(root);
  const tested = failedSinceReopen(events, number);
  const { needs } = tested ? standingOf(root, number, { testOn: card?.testOn ?? null, events }) : { needs: [] };
  comment(root, number, `Reopened by QA.\n\n${bugs.join(' ')}`);
  addLabel(root, number, REOPENED_LABEL);
  const moved = await moveTask(context, number, 'todo');
  logEvent(root, 'reopen', { issue: Number(number) });
  const agent = assignAgent(context, number, NO_AGENT, moved.opened);
  const answer = { ok: true, project: moved.board, row: moved.row, ...(agent.ok ? {} : { agent }) };
  if (!tested) return answer;
  if (needs.length > 0) assignTestOn(context, number, testOnOf(needs), moved.opened);
  const round = roundStep(context, [String(number), 'qa']);
  return { ...answer, round: round.ok ? { rounds: round.rounds, left: round.left } : { capped: true, reason: round.reason } };
}
