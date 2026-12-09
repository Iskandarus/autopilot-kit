// The ready step: the gates a pull request passes before the owner sees it, the cheap ones before the heavy checks queue for the processor, then the card in the bot, or with --solo only the board, for a chat alone.

import { reusableChecks } from '../checks/reuse.mjs';
import { containsMain, pullRequest, readyPlan, runChecks, untickedItems } from '../gates.mjs';
import { casesRefusal } from '../parallel/cases.mjs';
import { REOPENED_LABEL, issueBody, issueView, removeLabel } from '../parallel/issues.mjs';
import { handOverOrRetry, moveTask } from '../parallel/tasks.mjs';
import { openWorktree } from '../parallel/worktrees.mjs';
import { logEvent } from '../run/events.mjs';
import { markPosted, postedEntry, wasPosted } from '../service/state.mjs';
import { currentBranch } from '../solo/guard.mjs';
import { sessionData } from './ask.mjs';
import { splitFlags } from './flags.mjs';
import { runHeavy } from './heavy.mjs';

function flagsRefusal({ words, flags }) {
  if (flags.ruQuestion !== null || flags.ruOptions.length > 0 || flags.decisionsRead) return 'ready takes only --ru-title and --solo; --ru-question, --ru-option and --decisions-read belong to ask.';
  if (flags.solo && (words.length > 0 || flags.ruTitle !== null)) return 'ready --solo takes no summary and no --ru-title: it sends nothing to the bot. Give the owner the link in the chat.';
  return null;
}

const refused = ({ refusal, timedOut }) => ({ ok: false, reason: refusal, ...(timedOut ? { timedOut } : {}) });

const withReused = (reused = []) => (reused.length > 0 ? { reused } : {});

const failedOn = ({ failures, timedOut }, log) => ({
  refusal: `Failed on the branch head: ${failures.map((name) => (timedOut.includes(name) ? `${name} (timed out)` : name)).join(', ')}. The output is in ${log}. Fix on the branch and call ready again.`,
  timedOut,
});

function passCheapGates(root, number, pr) {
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
  if (refusal) return { refusal };
  const reused = reusableChecks(path, number, pull);
  const plan = readyPlan(path, pull, number, new Set(reused.map(({ name }) => name)));
  const cheap = runChecks(plan.cheap, plan.log, { history: plan.history, lessons: plan.lessons });
  if (cheap.failures.length > 0) return failedOn(cheap, plan.log);
  return { pull, reused, plan };
}

async function passGates(context, number, pr) {
  const gated = passCheapGates(context.root, number, pr);
  if (gated.refusal) return gated;
  const heavy = await runHeavy(context, { number, pr }, gated.plan);
  if (heavy.refusal) return heavy;
  if (heavy.failures.length > 0) return failedOn(heavy, gated.plan.log);
  return gated;
}

async function soloHandOver(context, number, { pull, reused }) {
  const moved = await moveTask(context, number, 'owner');
  if (!moved.board) return { ok: false, retry: true, reason: 'The checks passed, but the card did not move to Waiting for owner. Call ready --solo again.' };
  return { ok: true, url: pull.url, row: moved.row, ...withReused(reused) };
}

async function botHandOver(context, number, pr, posted, { words, flags }, reused = []) {
  const { root, service } = context;
  if (!wasPosted(context.stateDir, posted)) {
    const { url, title } = issueView(root, number);
    try {
      await service.postCard({ issue: Number(number), pr: Number(pr), title: flags.ruTitle ?? title, summary: words.join(' '), url });
    } catch (error) {
      return { ok: false, retry: true, reason: `The checks passed, but the service did not take the card: ${error.message}. Call ready again once it answers.` };
    }
    markPosted(context.stateDir, posted, withReused(reused));
  }
  removeLabel(root, number, REOPENED_LABEL);
  const refusal = await handOverOrRetry(context, number, 'ready', posted);
  if (refusal) return refusal;
  logEvent(root, 'ready', { issue: Number(number), pr: Number(pr), ...withReused(reused), ...sessionData() });
  return { ok: true, ...withReused(reused) };
}

export async function readyStep(context, [number, pr, ...rest]) {
  const split = splitFlags(rest);
  if (split.error) return { ok: false, reason: split.error };
  const flagged = flagsRefusal(split);
  if (flagged) return { ok: false, reason: flagged };
  if (!split.flags.solo) {
    const posted = `card ${number} ${pr} ${pullRequest(pr, context.root).head}`;
    const kept = postedEntry(context.stateDir, posted);
    if (kept) return botHandOver(context, number, pr, posted, split, Array.isArray(kept.reused) ? kept.reused : []);
    const gated = await passGates(context, number, pr);
    if (gated.refusal) return refused(gated);
    return botHandOver(context, number, pr, posted, split, gated.reused);
  }
  const gated = await passGates(context, number, pr);
  if (gated.refusal) return refused(gated);
  return soloHandOver(context, number, gated);
}
