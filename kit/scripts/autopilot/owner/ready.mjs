// The ready step: the gates a pull request passes before the owner sees it, the cheap ones before the heavy checks queue for the processor, then the card in the bot, or with --solo only the board, for a chat alone; a card whose checks passed in a clean worktree at the head but which was not posted runs every gate but the checks on the next call for the same head.

import { beginGate, recordGate } from '../checks/covers.mjs';
import { OBJECT_ID, checksConfigHash } from '../checks/record.mjs';
import { cleanHeadTree, reusableChecks } from '../checks/reuse.mjs';
import { readyChoice } from '../heavy/run/remote.mjs';
import { containsMain, pullRequest, readyPlan, runChecks, untickedItems } from '../gates.mjs';
import { casesRefusal } from '../parallel/cases.mjs';
import { REOPENED_LABEL, issueBody, issueView, removeLabel } from '../parallel/issues.mjs';
import { handOverOrRetry, moveTask } from '../parallel/tasks.mjs';
import { openWorktree } from '../parallel/worktrees.mjs';
import { logEvent } from '../run/events.mjs';
import { checkedEntry, markChecked, markPosted, postedEntry, wasPosted } from '../service/state.mjs';
import { currentBranch } from '../solo/guard.mjs';
import { sessionData } from './ask.mjs';
import { splitFlags } from './flags.mjs';
import { runHeavy } from './heavy.mjs';

function flagsRefusal({ words, flags }) {
  if (flags.ruQuestion !== null || flags.ruOptions.length > 0 || flags.decisionsRead) return 'ready takes only --ru-title and --solo; --ru-question, --ru-option and --decisions-read belong to ask.';
  if (flags.solo && (words.length > 0 || flags.ruTitle !== null)) return 'ready --solo takes no summary and no --ru-title: it sends nothing to the bot. Give the owner the link in the chat.';
  return null;
}

const withRemote = (remote) => (remote ? { remote } : {});

const refused = ({ refusal, timedOut, remote }) => ({ ok: false, reason: refusal, ...(timedOut ? { timedOut } : {}), ...withRemote(remote) });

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

function passPullGates(root, number, pr) {
  const pull = pullRequest(pr, root);
  if (!pull.open) return { refusal: `Pull request #${pr} is not open.` };
  if (!pull.mergeable) return { refusal: `Pull request #${pr} conflicts with main: rebase on origin/main and push.` };
  const opened = currentBranch(root) === pull.branch ? { path: root } : openWorktree(root, pull.branch);
  if (opened.reason) return { refusal: opened.reason };
  const { path } = opened;
  if (!containsMain(path)) return { refusal: 'The branch head does not contain the current origin/main: rebase on origin/main and push, then call ready again.' };
  const unticked = untickedItems(pull.body);
  if (unticked.length > 0) return { refusal: `The pull request description has unticked items: ${unticked.join('; ')}. Do them or tick them, then call ready again.` };
  const refusal = casesRefusal(path, issueBody(root, number), number);
  return refusal ? { refusal } : { pull, path };
}

function passCheapGates(root, number, pr) {
  const gated = passPullGates(root, number, pr);
  if (gated.refusal) return gated;
  const { pull, path } = gated;
  const begun = beginGate(path, pull);
  const reused = reusableChecks(path, number, pull);
  const plan = readyPlan(path, pull, number, new Set(reused.map(({ name }) => name)));
  const cheap = runChecks(plan.cheap, plan.log, { history: plan.history, lessons: plan.lessons });
  if (cheap.failures.length > 0) return failedOn(cheap, plan.log);
  return { pull, path, begun, reused, plan: { ...plan, root: path, remote: plan.heavy.length > 0 ? readyChoice(path, pull) : null } };
}

async function passGates(context, number, pr) {
  const gated = passCheapGates(context.root, number, pr);
  if (gated.refusal) return gated;
  const heavy = await runHeavy(context, { step: 'ready', what: `ready ${number} ${pr}` }, gated.plan);
  if (heavy.refusal) return heavy;
  if (heavy.stopped) return stoppedOn(heavy, gated.plan.log);
  if (heavy.failures.length > 0) return failedOn(heavy, gated.plan.log);
  recordGate(context, number, gated);
  return { ...gated, ...withRemote(heavy.remote) };
}

/** Every gate but the checks for a card marked checked on `head` under the same checks configuration: a gate's refusal, or null when there is no such mark or the head moved. */
function passMarkedGates(context, number, pr, posted, head) {
  const mark = checkedEntry(context.stateDir, posted);
  if (!OBJECT_ID.test(head ?? '') || !mark || mark.configHash !== checksConfigHash()) return null;
  const gated = passPullGates(context.root, number, pr);
  if (gated.refusal) return gated;
  return gated.pull.head === head ? { pull: gated.pull, reused: reusedOf(mark) } : null;
}

const checkedOnHead = (gated, head) => !gated.refusal && gated.pull.head === head && cleanHeadTree(gated.path, gated.pull) !== null;

async function passCardGates(context, number, pr, posted, head) {
  const marked = passMarkedGates(context, number, pr, posted, head);
  if (marked) return marked;
  const gated = await passGates(context, number, pr);
  if (checkedOnHead(gated, head)) markChecked(context.stateDir, posted, { configHash: checksConfigHash(), ...withReused(gated.reused) });
  return gated;
}

async function soloHandOver(context, number, { pull, reused, remote }) {
  const moved = await moveTask(context, number, 'owner');
  if (!moved.board) return { ok: false, retry: true, reason: 'The checks passed, but the card did not move to Waiting for owner. Call ready --solo again.' };
  return { ok: true, url: pull.url, row: moved.row, ...withReused(reused), ...withRemote(remote) };
}

async function postCard({ root, service, stateDir }, number, pr, posted, { words, flags }, reused) {
  let issue;
  try {
    issue = issueView(root, number);
  } catch (error) {
    return { ok: false, retry: true, reason: `The checks passed, but the issue's URL and title could not be read: ${error.message}. Call ready again.` };
  }
  try {
    await service.postCard({ issue: Number(number), pr: Number(pr), title: flags.ruTitle ?? issue.title, summary: words.join(' '), url: issue.url });
  } catch (error) {
    return { ok: false, retry: true, reason: `The checks passed, but the service did not take the card: ${error.message}. Call ready again once it answers.` };
  }
  markPosted(stateDir, posted, withReused(reused));
  return null;
}

async function botHandOver(context, number, pr, posted, split, reused = [], remote = undefined) {
  const { root } = context;
  if (!wasPosted(context.stateDir, posted)) {
    const failed = await postCard(context, number, pr, posted, split, reused);
    if (failed) return failed;
  }
  removeLabel(root, number, REOPENED_LABEL);
  const refusal = await handOverOrRetry(context, number, 'ready', posted);
  if (refusal) return refusal;
  logEvent(root, 'ready', { issue: Number(number), pr: Number(pr), ...withReused(reused), ...sessionData() });
  return { ok: true, ...withReused(reused), ...withRemote(remote) };
}

export async function readyStep(context, [number, pr, ...rest]) {
  const split = splitFlags(rest);
  if (split.error) return { ok: false, reason: split.error };
  const flagged = flagsRefusal(split);
  if (flagged) return { ok: false, reason: flagged };
  if (!split.flags.solo) {
    const { head } = pullRequest(pr, context.root);
    const posted = `card ${number} ${pr} ${head}`;
    const kept = postedEntry(context.stateDir, posted);
    if (kept) return botHandOver(context, number, pr, posted, split, reusedOf(kept));
    const gated = await passCardGates(context, number, pr, posted, head);
    if (gated.refusal) return refused(gated);
    return botHandOver(context, number, pr, posted, split, gated.reused, gated.remote);
  }
  const gated = await passGates(context, number, pr);
  if (gated.refusal) return refused(gated);
  return soloHandOver(context, number, gated);
}
