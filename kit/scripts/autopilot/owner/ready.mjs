// The ready step, for a pull request whose head is a 40-character lowercase commit: the gates a pull request passes before the owner sees it, the cheap ones before the heavy checks queue for the processor, then, while the checked commit is still the head of the pull request, the card in the bot naming that commit, the one the owner's Merge merges, or no card when every rule of a merge by the session holds, or with --solo only the board, for a chat alone; a card whose checks passed in a clean worktree at the head but which was not posted runs every gate but the checks on the next call for the same head.

import { beginGate, recordGate } from '../checks/covers.mjs';
import { CARD_HEAD, headRefusal, replacedHead, settledPull, short } from '../checks/pull-head.mjs';
import { OBJECT_ID, checksConfigHash } from '../checks/record.mjs';
import { cleanHeadTree, reusableChecks } from '../checks/reuse.mjs';
import { runFields } from '../heavy/run/places.mjs';
import { readyChoice } from '../heavy/run/remote.mjs';
import { containsMain, pullRequest, readyPlan, runChecks, untickedItems } from '../gates.mjs';
import { casesRefusal } from '../parallel/cases.mjs';
import { uxGate, uxLine } from '../parallel/testing/ux/gate.mjs';
import { REOPENED_LABEL, issueBody, issueView, removeLabel } from '../parallel/issues.mjs';
import { handOverOrRetry, moveTask } from '../parallel/tasks.mjs';
import { openWorktree } from '../parallel/worktrees.mjs';
import { realClock } from '../service/clock.mjs';
import { checkedEntry, clearPosted, keep, markChecked, markPosted, postedEntry, proveWritable, tryRead, wasPosted } from '../service/state.mjs';
import { currentBranch } from '../solo/guard.mjs';
import { logPost } from './ask.mjs';
import { retryBeforePost } from './before-post.mjs';
import { splitFlags, splitWord } from './flags.mjs';
import { dropApproval, readyDecision } from './merge/step.mjs';
import { runHeavy } from './heavy.mjs';
import { cardOverLimits } from './questions/limits.mjs';
import { causeOf, isRefusal } from './questions/refused.mjs';
import { reviewLostAnswer, reviewRefusal } from './review/gate.mjs';

function flagsRefusal({ words, flags }) {
  if (flags.ruQuestion !== null || flags.ruOptions.length > 0 || flags.decisionsRead) return 'ready takes only --ru-title, --solo, --here and --cloud; --ru-question, --ru-option and --decisions-read belong to ask.';
  if (flags.solo && (words.length > 0 || flags.ruTitle !== null)) return 'ready --solo takes no summary and no --ru-title: it sends nothing to the bot. Give the owner the link in the chat.';
  return null;
}

const summaryOf = ({ words }) => words.join(' ');

/** Why the service would take no card with the texts ready was given, each over its limit named; null when both fit. */
function lengthRefusal(split) {
  const over = cardOverLimits({ summary: summaryOf(split), ruTitle: split.flags.ruTitle });
  return over.length > 0 ? `Too long for the service: ${over.join('; ')}. No check ran and nothing went to the owner. Call ready again with this fixed.` : null;
}

const withRemote = (remote) => (remote ? { remote } : {});

const withOverLimit = ({ overLocalLimit }) => (overLocalLimit ? { overLocalLimit } : {});

const refused = ({ refusal, retry, timedOut, remote }) => ({ ok: false, ...(retry ? { retry } : {}), reason: refusal, ...(timedOut ? { timedOut } : {}), ...withRemote(remote) });

const withNotKept = ({ stateNotKept }) => (stateNotKept ? { stateNotKept } : {});

const withSessionMerge = ({ sessionMerge }) => (sessionMerge ? { sessionMerge } : {});

const withUx = ({ ux }) => (ux ? { ux } : {});

const withReused = (reused = []) => (reused.length > 0 ? { reused } : {});

const reusedOf = (entry) => (Array.isArray(entry.reused) ? entry.reused : []);

const failedOn = ({ failures, timedOut, remote }, log) => ({
  refusal: `Failed on the branch head: ${failures.map((name) => (timedOut.includes(name) ? `${name} (timed out)` : name)).join(', ')}. The output is in ${log}. Fix on the branch and call ready again.`,
  timedOut,
  remote,
});

const stoppedOn = ({ stopped, remote }, log) => ({
  refusal: `ready was stopped by a signal while ${stopped}, and started nothing more. The output is in ${log}. Call ready again.`,
  remote,
});

function passPullGates(root, number, pull, { solo }) {
  if (!pull.open) return { refusal: `Pull request #${pull.number} is not open.` };
  if (!pull.mergeable) return { refusal: `Pull request #${pull.number} conflicts with main: rebase on origin/main and push.` };
  const opened = currentBranch(root) === pull.branch ? { path: root } : openWorktree(root, pull.branch);
  if (opened.reason) return { refusal: opened.reason };
  const { path } = opened;
  const offHead = headRefusal(root, path, pull, number);
  if (offHead) return { refusal: offHead };
  if (!containsMain(path)) return { refusal: 'The branch head does not contain the current origin/main: rebase on origin/main and push, then call ready again.' };
  const unticked = untickedItems(pull.body);
  if (unticked.length > 0) return { refusal: `The pull request description has unticked items: ${unticked.join('; ')}. Do them or tick them, then call ready again.` };
  const noCases = casesRefusal(path, issueBody(root, number), number);
  if (noCases) return { refusal: noCases };
  const { refusal, ux } = uxGate(root, pull, number, { solo });
  if (refusal) return { refusal };
  return reviewRefusal(root, pull, solo ? 'ready --solo' : 'ready') ?? { pull, path, ...withUx({ ux }) };
}

function passCheapGates({ root, queue }, number, pr, { solo, word }) {
  const gated = passPullGates(root, number, pullRequest(pr, root), { solo });
  if (gated.refusal) return gated;
  const { pull, path } = gated;
  const begun = beginGate(path, pull);
  const reused = reusableChecks(path, number, pull);
  const plan = readyPlan(path, pull, number, new Set(reused.map(({ name }) => name)), { dir: queue?.dir, fields: runFields('ready') });
  const cheap = runChecks(plan.cheap, plan.log, { history: plan.history, lessons: plan.lessons });
  if (cheap.failures.length > 0) return failedOn(cheap, plan.log);
  return { pull, path, begun, reused, ...withUx(gated), plan: { ...plan, root: path, remote: plan.heavy.length > 0 ? readyChoice(path, pull, word) : null } };
}

async function passGates(context, number, pr, options) {
  const gated = passCheapGates(context, number, pr, options);
  if (gated.refusal) return gated;
  const heavy = await runHeavy(context, { step: 'ready', what: `ready ${number} ${pr}` }, gated.plan);
  if (heavy.refusal) return heavy;
  if (heavy.stopped) return stoppedOn(heavy, gated.plan.log);
  if (heavy.failures.length > 0) return failedOn(heavy, gated.plan.log);
  return { ...gated, ...withRemote(heavy.remote), ...withOverLimit(heavy), ...recordGate(context, number, gated) };
}

/** Every gate but the checks for a card marked checked on `head` under the same checks configuration: a gate's refusal, or null when there is no such mark or the head moved. */
function passMarkedGates(context, number, pr, posted, head, { solo }) {
  const mark = checkedEntry(context.stateDir, posted, context.stateLock);
  if (!OBJECT_ID.test(head ?? '') || !mark || mark.configHash !== checksConfigHash()) return null;
  const gated = passPullGates(context.root, number, pullRequest(pr, context.root), { solo });
  if (gated.refusal) return gated;
  return gated.pull.head === head ? { pull: gated.pull, reused: reusedOf(mark), ...withUx(gated) } : null;
}

const checkedOnHead = (gated, head) => !gated.refusal && gated.pull.head === head && cleanHeadTree(gated.path, gated.pull) !== null;

async function passCardGates(context, number, pr, posted, head, { solo, word }) {
  const look = () => passMarkedGates(context, number, pr, posted, head, { solo });
  const marked = solo ? (tryRead(look).value ?? null) : look();
  if (marked) return marked;
  const gated = await passGates(context, number, pr, { solo, word });
  if (!checkedOnHead(gated, head)) return gated;
  const mark = { configHash: checksConfigHash(), ...withReused(gated.reused) };
  return { ...gated, ...keep(() => markChecked(context.stateDir, posted, mark, context.stateLock)) };
}

const cardKey = (number, pr, head) => `card ${number} ${pr} ${head}`;

/** Why no gate runs for pull request `pr` at `head`: the card the owner merges names its head, which the service takes only as a 40-character lowercase commit; null when it is one. */
const headFormRefusal = (pr, head) => (CARD_HEAD.test(head ?? '') ? null : `GitHub shows ${head} as the head of pull request #${pr}, which is not a 40-character lowercase commit, so no check ran and nothing went to the owner: the card names the head the owner merges. Tell the owner.`);

/** Whether the service answered 422 naming the card's `head`. */
const headRefused = ({ status, detail }) => status === 422 && Array.isArray(detail) && detail.some((entry) => Array.isArray(entry?.loc) && entry.loc[0] === 'body' && entry.loc[1] === 'head');

/** Why no card goes out for the `checked` head of pull request `pr`: another head took its place, or the pull request could not be read again and the step `again` is called again; null when the head stays. */
function headMovedAnswer(root, pr, checked, again) {
  let replaced;
  try {
    replaced = replacedHead(root, pr, checked);
  } catch (error) {
    return { ok: false, retry: true, reason: `The checks passed, but the head of pull request #${pr} could not be read again: ${error.message}. Call ${again} again.` };
  }
  return replaced && { ok: false, reason: `The checks passed on ${short(checked)}, but the head of pull request #${pr} is ${short(replaced)} now, so nothing went to the owner. Call ready again: it checks the new head.` };
}

async function soloHandOver(context, number, posted, { pull, reused, remote, ...gated }) {
  const lost = headMovedAnswer(context.root, pull.number, pull.head, 'ready --solo') ?? reviewLostAnswer(context.root, pull, 'ready --solo');
  if (lost) return lost;
  const moved = await moveTask(context, number, 'owner');
  if (!moved.board) return { ok: false, retry: true, reason: 'The checks passed, but the card did not move to Waiting for owner. Call ready --solo again.' };
  const cleared = keep(() => clearPosted(context.stateDir, posted, context.stateLock));
  return { ok: true, url: pull.url, row: moved.row, ...withUx(gated), ...withReused(reused), ...withRemote(remote), ...withOverLimit(gated), ...withNotKept(gated.stateNotKept ? gated : cleared) };
}

/** Posts the card naming the `checked` head, marks it and logs its event: `{headMoved}` or `{failed}` when it was not posted or `checked` is no card head, else the `stateNotKept` of the mark. */
async function postCard({ root, service, stateDir, stateLock }, number, pr, posted, { words, flags, line }, { reused, ux, checked }) {
  if (!CARD_HEAD.test(checked ?? '')) return { failed: { ok: false, reason: `The checks passed, but GitHub shows ${checked} as the head of pull request #${pr}, which is not a 40-character lowercase commit, so nothing went to the owner and the card is not marked sent: tell the owner.` } };
  const summary = [summaryOf({ words }), uxLine(ux), line].filter(Boolean).join('\n');
  const [over] = cardOverLimits({ summary, ruTitle: flags.ruTitle }, 'the summary with the lines ready adds to it');
  if (over) return { failed: { ok: false, reason: `The checks passed on ${short(checked)}, but the card is too long for the service: ${over}. Nothing went to the owner and the card is not marked sent: shorten the summary and call ready again.` } };
  let issue;
  try {
    issue = issueView(root, number);
  } catch (error) {
    return { failed: { ok: false, retry: true, reason: `The checks passed, but the issue's URL and title could not be read: ${error.message}. Call ready again.` } };
  }
  proveWritable(stateDir, stateLock);
  const headMoved = headMovedAnswer(root, pr, checked, 'ready');
  if (headMoved) return headMoved.retry ? { failed: headMoved } : { headMoved };
  const reviewLost = reviewLostAnswer(root, { number: Number(pr), head: checked }, 'ready');
  if (reviewLost) return { failed: reviewLost };
  try {
    await service.postCard({ issue: Number(number), pr: Number(pr), title: flags.ruTitle ?? issue.title, summary, url: issue.url, head: checked });
  } catch (error) {
    if (headRefused(error)) return { failed: { ok: false, reason: `The checks passed on ${short(checked)}, but the service refused the head of the card: ${error.message}. Nothing went to the owner and the card is not marked sent: tell the owner.` } };
    if (isRefusal(error)) return { failed: { ok: false, reason: `The checks passed on ${short(checked)}, but the service refused the card: ${causeOf(error)}. The same card is refused again, so nothing went to the owner and the card is not marked sent: fix what it names and call ready again.` } };
    return { failed: { ok: false, retry: true, reason: `The checks passed, but the service did not take the card: ${error.message}. Call ready again once it answers.` } };
  }
  const kept = keep(() => markPosted(stateDir, posted, withReused(reused), stateLock));
  logPost(root, 'ready', { issue: Number(number), pr: Number(pr), ...withReused(reused) });
  return kept;
}

async function botHandOver(context, number, pr, posted, split, gated) {
  const { root } = context;
  const { reused, remote, ux } = gated;
  const { headMoved, failed, ...marked } = wasPosted(context.stateDir, posted, context.stateLock) ? {} : await postCard(context, number, pr, posted, split, { reused, ux, checked: gated.pull.head });
  if (headMoved) return headMoved;
  if (failed) return { ...failed, ...withNotKept(gated) };
  removeLabel(root, number, REOPENED_LABEL);
  const { refusal, ...kept } = await handOverOrRetry(context, number, 'ready', posted, marked);
  return refusal ?? { ok: true, ...withUx(gated), ...withReused(reused), ...withRemote(remote), ...withOverLimit(gated), ...withNotKept(gated), ...withSessionMerge(split), ...kept };
}

/** Hands the pull request to `merge` of the session: no card, the ready event marked `merge: "session"` and the reopened label gone. */
function sessionHandOver({ root }, number, pr, gated) {
  logPost(root, 'ready', { issue: Number(number), pr: Number(pr), ...withReused(gated.reused), merge: 'session' });
  removeLabel(root, number, REOPENED_LABEL);
  return { ok: true, merge: 'session', head: gated.pull.head, ...withUx(gated), ...withReused(gated.reused), ...withRemote(gated.remote), ...withOverLimit(gated), ...withNotKept(gated) };
}

async function ready(context, args) {
  const { word, rest: [number, pr, ...rest] = [], error } = splitWord(args);
  if (error) return { ok: false, reason: error };
  const split = splitFlags(rest);
  if (split.error) return { ok: false, reason: split.error };
  const flagged = flagsRefusal(split) ?? lengthRefusal(split);
  if (flagged) return { ok: false, reason: flagged };
  const undropped = dropApproval(context, number, pr, split.flags);
  if (undropped) return undropped;
  const settled = await settledPull(context.root, pr, context.clock ?? realClock);
  const badHead = headFormRefusal(pr, settled.head);
  if (badHead) return { ok: false, reason: badHead };
  if (settled.unshown) return refused(passPullGates(context.root, number, settled, split.flags));
  const { head } = settled;
  const posted = cardKey(number, pr, head);
  if (!split.flags.solo) {
    const kept = postedEntry(context.stateDir, posted, context.stateLock);
    if (kept) return botHandOver(context, number, pr, posted, split, { reused: reusedOf(kept) });
  }
  const gated = await passCardGates(context, number, pr, posted, head, { solo: split.flags.solo, word });
  if (gated.refusal) return refused(gated);
  const card = cardKey(number, pr, gated.pull.head);
  if (split.flags.solo) return soloHandOver(context, number, card, gated);
  const decided = readyDecision(context, number, pr, gated.pull.head);
  if (decided.session) return sessionHandOver(context, number, pr, gated);
  return botHandOver(context, number, pr, card, { ...split, ...decided }, gated);
}

export const readyStep = (context, args) => retryBeforePost('ready', () => ready(context, args));
