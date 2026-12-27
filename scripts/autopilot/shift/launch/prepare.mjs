// Prepares the launch of an agent: checks all that can refuse it and builds its brief, and only then records its round and its waiting line.

import { existsSync, readFileSync } from 'node:fs';
import { readEvents } from '../../analyze/read/journal.mjs';
import { mainFolderOf } from '../../analyze/read/folders.mjs';
import { config } from '../../config/active.mjs';
import { authorJudge, RELEASE_LABEL } from '../../issues/authors.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { holdOf } from '../../issues/release.mjs';
import { issueRead } from '../../parallel/issues.mjs';
import { readState } from '../../parallel/rows/action/journal.mjs';
import { REVIEWER, TEST_DESIGNER } from '../../parallel/rows/action/names.mjs';
import { allEvents, ofIssue } from '../../parallel/testing/verdicts.mjs';
import { begunTask, worktreeRefusal } from '../../push/task.mjs';
import { eventsPathOf } from '../../run/journal.mjs';
import { currentBranch } from '../../solo/guard.mjs';
import { REVERT_ROUND, ROUND_CAP, ROUND_KINDS, capHolds, capRefusal, roundStep, roundUnused, roundsOf } from '../rounds.mjs';
import { addedText } from './args.mjs';
import { briefOf } from './brief.mjs';
import { EXPLORE, OUTCOMES, branchHead, isTester, lastPass, unended, writes } from './passes.mjs';
import { openJournal, recordLaunch } from './record.mjs';
import { FIXER, strengthOf } from './strength.mjs';

const kinds = ROUND_KINDS.join('|');
const refuse = (reason, more = {}) => ({ refusal: { ok: false, ...more, reason } });

function roleRefusal(role, kind) {
  if (isTester(role)) return `${role} is a tester: its first step test-take picks its card, so start it with no launch.`;
  if (role === EXPLORE) return `${EXPLORE} works on no task: start it with no launch.`;
  const known = [...new Set([...Object.keys(config().roles), FIXER, REVIEWER, TEST_DESIGNER])];
  if (!known.includes(role)) return `${role} is not a role launch starts. Roles: ${known.join(', ')}.`;
  if (kind && !writes(role)) return `A pass of the ${role} is not a round: launch it with no --round.`;
  if (kind && ![...ROUND_KINDS, REVERT_ROUND].includes(kind)) return `${kind} is not a kind of round: ${kinds}.`;
  return null;
}

/** The body of the issue, or why no agent is started on it: it cannot be read, or its text is held. */
function bodyRead(root, issue) {
  try {
    const read = issueRead(root, issue);
    const { held, warning } = holdOf(root, authorJudge(root), issue, read);
    if (!held) return { body: read.body };
    const why = warning ? ` ${warning}` : '';
    return refuse(`The text of issue ${issue} is held, since its author is not one of the repository's people: only the owner's label ${RELEASE_LABEL} lets an agent work on it.${why}`, { held: true });
  } catch (error) {
    return refuse(`Issue ${issue} could not be read: ${reasonOf(error)}. Call launch again.`, { retry: true });
  }
}

/** Why an agent that writes cannot work in the worktree of the task; its uncommitted changes and a rebase cut half way are its own to go on with. */
function writersRefusal(issue, task) {
  if (!task) return `Issue ${issue} has no begin event in the run journals: begin it first.`;
  if (!existsSync(task.worktree)) return `The worktree ${task.worktree} of issue ${issue} does not exist: begin it again.`;
  const current = currentBranch(task.worktree);
  return current && current !== task.branch ? `The worktree ${task.worktree} is on ${current}, not on the task's branch ${task.branch}.` : null;
}

/** The branch, the worktree and the head of the task as `{task}`, null for a test designer before it is begun, or the refusal. */
function placeOf(root, issue, role) {
  const begun = begunTask(root, issue);
  if (role === TEST_DESIGNER) return { task: begun && existsSync(begun.worktree) ? begun : null };
  const refusal = role === REVIEWER ? worktreeRefusal(issue, begun) : writersRefusal(issue, begun);
  if (refusal) return refuse(refusal);
  const head = branchHead(root, begun.branch);
  return head ? { task: { ...begun, head } } : refuse(`The head of the branch ${begun.branch} of issue ${issue} cannot be read.`);
}

/** Refuses a second agent that writes beside one at work, by the lines of State and by the starts with no end. */
function atWorkRefusal(journal, issue, own) {
  const { agents } = readState(readFileSync(journal, 'utf8'));
  const ids = [...new Set([...agents.filter((agent) => agent.issue === issue && writes(agent.role)).map(({ id }) => id), ...unended(own)])];
  if (ids.length === 0) return null;
  return `An agent of task ${issue} is not ended: ${ids.join(', ')}. When it has returned, run launch ${issue} --ended <agent id> <${OUTCOMES.join('|')}> first.`;
}

/** The round of the launch: `{use}`, one recorded and not used yet; `{record}`, the kind of a new one; `{}` when the pass needs none; or the refusal. */
function roundFor(root, issue, { events, own, role, kind }) {
  const rounds = roundsOf(events, issue);
  const last = lastPass(root, rounds.length > 0 ? ofIssue(events, issue) : own);
  const spentAtCap = capHolds(events, issue) && !roundUnused(events, issue, root);
  if (last.waits && rounds.length > 0 && !spentAtCap) {
    const waiting = last.round.kind;
    if (kind && kind !== waiting) return refuse(`A round ${waiting} of task ${issue} is recorded and not used yet: launch with no --round or with --round ${waiting}.`);
    return { use: { kind: waiting, rounds: rounds.length, left: Math.max(0, ROUND_CAP - rounds.length), recorded: false } };
  }
  if (!kind && !last.spent && !last.waits) return {};
  const named = kind ?? (role === FIXER ? FIXER : null);
  if (!named && spentAtCap) return { refusal: capRefusal(events, issue) };
  if (!named) return refuse(`The work on task ${issue} was handed back, so this launch is a new round: name its kind with --round <${kinds}>.`);
  return ROUND_KINDS.includes(named) ? { record: named } : refuse(`${named} is not a kind of round launch records: ${kinds}.`);
}

/** All the launch needs, checked and built with nothing written: `{role, task, strength, round, brief}`, or the refusal. */
function plan(context, journal, { issue, role, kind, file }) {
  const { root } = context;
  const wrongRole = roleRefusal(role, kind);
  if (wrongRole) return refuse(wrongRole);
  const { body, refusal: unread } = bodyRead(root, issue);
  if (unread) return { refusal: unread };
  const { task, refusal: noPlace } = placeOf(root, issue, role);
  if (noPlace) return { refusal: noPlace };
  const main = mainFolderOf(root);
  const { text: added, reason: notAdded } = addedText(file, [main, ...(task ? [task.worktree] : [])]);
  if (notAdded) return refuse(notAdded);
  const own = ofIssue(allEvents(root), issue);
  const atWork = writes(role) ? atWorkRefusal(journal, issue, own) : null;
  if (atWork) return refuse(atWork);
  const round = writes(role) ? roundFor(root, issue, { events: readEvents(eventsPathOf(journal)).events, own, role, kind }) : {};
  if (round.refusal) return round;
  const { reason: noTier, ...strength } = strengthOf(root, { role, body, head: task?.head });
  if (noTier) return refuse(noTier);
  return { task, round, strength, brief: briefOf({ role, issue, main, task, added }) };
}

/** Records the kind of a new round by the rules of `round`, and answers the round of the launch, or the refusal of `round` as it is. */
function takeRound(context, issue, { use = null, record }) {
  if (!record) return { round: use };
  const answer = roundStep(context, [String(issue), record]);
  if (!answer.ok) return { refusal: answer };
  const { kind, rounds, left } = answer;
  return { round: { kind, rounds, left, recorded: true } };
}

export function prepareLaunch(context, call) {
  const { journal, reason } = openJournal(context.root);
  if (reason) return { ok: false, reason };
  const planned = plan(context, journal, call);
  if (planned.refusal) return planned.refusal;
  const { issue, role } = call;
  const { round, refusal } = takeRound(context, issue, planned.round);
  if (refusal) return refusal;
  const { task, strength, brief } = planned;
  recordLaunch(context, journal, { issue, role, ...strength, ...(task ?? {}) });
  return { ok: true, issue, role, round, ...strength, brief };
}
