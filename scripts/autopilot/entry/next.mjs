import { warnOfLowLimits } from '../relay/limits/warn.mjs';
import { logLimits } from '../run/events.mjs';
import { releaseReady } from '../milestones/ready.mjs';
import { gatherRows } from '../parallel/rows/gather.mjs';
import { relayTookOver } from '../service/lock.mjs';
import { handleEvents } from '../service/events.mjs';
import { withWaitBudget } from '../service/state/wait-budget.mjs';
import { mainFolderRefusal } from '../solo/guard.mjs';
import { reportLimits } from './report-limits.mjs';
import { withStop } from './stop.mjs';

async function withLimitsAndRows(context, { owner: events, mergesLeft }) {
  let owner = events;
  try {
    await reportLimits(context.service);
    logLimits(context.root);
    owner = { ...(await warnOfLowLimits(context)), ...owner };
  } catch (error) {
    return { ...owner, ok: false, reason: `The plan limits could not be reported: ${error.message.replace(/\s+/g, ' ').slice(0, 500)}` };
  }
  if (withStop(context, {}).stop) return owner;
  const rows = await gatherRows(context, { merged: owner.merged, mergesLeft });
  return { ...rows, ...owner, merged: [...owner.merged, ...rows.merged], failed: [...owner.failed, ...rows.failed] };
}

export async function next(stepContext) {
  const context = withWaitBudget(stepContext);
  const held = mainFolderRefusal(context.root, context.stateDir, context.stateLock);
  if (held) return { ok: false, stop: 'now', reason: held };
  const taken = relayTookOver(context);
  if (taken) return taken;
  let events;
  try {
    events = await handleEvents(context);
  } catch (error) {
    return { ok: false, notes: [], reason: `The owner's events are not readable: ${error.message}` };
  }
  const answer = events.settle(await withLimitsAndRows(context, events));
  return answer.stop || answer.ok === false ? answer : { ...answer, ...releaseReady(context) };
}
