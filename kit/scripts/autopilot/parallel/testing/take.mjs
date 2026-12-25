// The test-take step: a free tester takes the next card its group can check, its branch brought onto the current origin/main and pushed, as push does.

import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { config } from '../../config/active.mjs';
import { roleOfBranch } from '../agent.mjs';
import { boardReadReason } from '../graphql-limit/reason.mjs';
import { REOPENED_LABEL, addLabel, comment } from '../issues.mjs';
import { STATUS } from '../project.mjs';
import { assignAgent, moveTask } from '../tasks.mjs';
import { fetchBranch, pushBranch, rebaseOnMain } from '../../push/branch.mjs';
import { worktreeRefusal } from '../../push/task.mjs';
import { logEvent } from '../../run/events.mjs';
import { processAlive } from '../../service/lock.mjs';
import { git } from '../../shell.mjs';
import { BY_TEST_TAKE, roundStep } from '../../shift/rounds.mjs';
import { setCard, testCards, toReview } from './cards.mjs';
import { agentOf, groupsOfAgent, qaGroups, testOnOf } from './groups.mjs';
import { candidates, placeFree } from './picker.mjs';
import { allEvents, latestTake, standingOf, taskOf } from './verdicts.mjs';

const TAKE_LOCK = 'test-take.lock';
const TAKE_LOCK_STALE_MS = 10 * 60 * 1000;
const TAKE_LOCK_POLL_MS = 100;

const firstLine = (error) => error.message.split('\n')[0].slice(0, 300);

function claimed(path) {
  try {
    writeFileSync(path, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

function lockStale(path) {
  try {
    if (Date.now() - statSync(path).mtimeMs > TAKE_LOCK_STALE_MS) return true;
    const { pid } = JSON.parse(readFileSync(path, 'utf8'));
    return Number.isInteger(pid) && !processAlive(pid);
  } catch (error) {
    return error.code === 'ENOENT';
  }
}

/** Runs one take at a time across the testers' processes, so a second tester reads the board after the first has moved its card. */
async function oneAtATime(stateDir, work) {
  mkdirSync(stateDir, { recursive: true });
  const path = join(stateDir, TAKE_LOCK);
  while (!claimed(path)) {
    if (lockStale(path)) rmSync(path, { force: true });
    else await delay(TAKE_LOCK_POLL_MS);
  }
  try {
    return await work();
  } finally {
    rmSync(path, { force: true });
  }
}

function onMain(card, task) {
  const refusal = worktreeRefusal(card.issue, task);
  if (refusal) return { skip: refusal };
  try {
    const fetched = fetchBranch(task.worktree, task.branch);
    if (fetched.refusal) return { skip: fetched.refusal };
    const rebase = rebaseOnMain(task.worktree);
    if (rebase.conflict) return { conflict: rebase.conflict };
    if (rebase.failed) return { skip: rebase.failed };
    const push = pushBranch(task.worktree, task.branch, fetched.remote);
    if (push.failed) return { skip: push.failed };
    return { head: git(['rev-parse', 'HEAD'], task.worktree) };
  } catch (error) {
    return { skip: firstLine(error) };
  }
}

async function toAuthor(context, card, task, files) {
  comment(context.root, card.issue, `No tester took this task: its branch ${task.branch} conflicts with origin/main in ${files.join(', ')}. The author rebases it.`);
  addLabel(context.root, card.issue, REOPENED_LABEL);
  const moved = await moveTask(context, String(card.issue), 'todo');
  const role = roleOfBranch(task.branch);
  if (role) assignAgent(context, String(card.issue), role, moved.opened);
  const round = roundStep(context, [String(card.issue), 'conflict'], config().flow.next ? { by: BY_TEST_TAKE } : {});
  return { issue: card.issue, files, ...(round.capped ? { capped: true } : {}) };
}

/** Prepares the card for the group: the head its tester checks, or why the card is passed over. */
async function prepare(context, card, group, events) {
  const task = taskOf(context.root, card.issue);
  if (card.status === STATUS.test) return { head: latestTake(events, card.issue)?.head ?? task?.head };
  const placed = onMain(card, task);
  if (!placed.head) return placed.conflict ? { conflict: await toAuthor(context, card, task, placed.conflict) } : placed;
  const { left } = standingOf(context.root, card.issue, { testOn: card.testOn, events });
  const testOn = testOnOf(left);
  if (!left.includes(group)) {
    if (left.length === 0) await toReview(context, card.issue, task);
    else await setCard(context, card.issue, { testOn });
    return { skip: `Nothing is left for ${group} at ${placed.head}.` };
  }
  return { head: placed.head, testOn: testOn === card.testOn ? null : testOn };
}

async function hand(context, card, group, { head, testOn }) {
  const step = card.status === STATUS.test ? null : 'test';
  logEvent(context.root, 'test_take', { issue: card.issue, group, head });
  const set = await setCard(context, card.issue, { step, agent: agentOf([...groupsOfAgent(card.agent), group]), ...(testOn ? { testOn } : {}) });
  return !step || set.board;
}

async function takeFor(context, group) {
  let cards;
  try {
    cards = await testCards(context);
  } catch (error) {
    return { ok: false, reason: boardReadReason(context.root, `The board is not readable: ${firstLine(error)}`) };
  }
  if (!placeFree(cards, group)) return { ok: true, taken: null };
  const events = allEvents(context.root);
  const conflicts = [];
  const skipped = [];
  const notes = () => ({ ...(conflicts.length > 0 ? { conflicts } : {}), ...(skipped.length > 0 ? { skipped } : {}) });
  for (const card of candidates(cards, group, events)) {
    const prepared = await prepare(context, card, group, events);
    if (prepared.conflict) conflicts.push(prepared.conflict);
    else if (!prepared.head) skipped.push({ issue: card.issue, reason: prepared.skip ?? 'The task has no head to test.' });
    else if (await hand(context, card, group, prepared)) return { ok: true, issue: card.issue, head: prepared.head, ...notes() };
    else skipped.push({ issue: card.issue, reason: 'The card did not move to In test.' });
  }
  return { ok: true, taken: null, ...notes() };
}

export async function testTakeStep(context, [group]) {
  if (!qaGroups().includes(group)) return { ok: false, reason: `Name a group: test-take <${qaGroups().join('|')}>.` };
  return oneAtATime(context.stateDir, () => takeFor(context, group));
}
