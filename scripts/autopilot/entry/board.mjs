import { markTask } from '../leftovers/marks.mjs';
import { NO_AGENT, agentOptions } from '../parallel/agent.mjs';
import { assignTestOn, testOnFlag } from '../parallel/fields/test-on.mjs';
import { applyThresholdArgs, readLimits } from '../parallel/limits.mjs';
import { setDependency } from '../parallel/issues.mjs';
import { assignAgent, moveTask } from '../parallel/tasks.mjs';
import { queueForTest } from '../parallel/testing/cards.mjs';
import { isAddress } from '../parallel/waits/lines.mjs';
import { recordUntil, recordWait } from '../parallel/waits/record.mjs';
import { reportLimits } from './report-limits.mjs';

export const ARCHIVED_REASON = 'The card of this issue is archived, so nothing was changed. Bring it back with gh project item-archive --undo, or tell the owner.';
const STEP_STATUS = ['backlog', 'todo', 'progress', 'review', 'readytest', 'test', 'blocked', 'cancelled'];

export async function agent(context, [number, name]) {
  const options = [...agentOptions(), NO_AGENT];
  if (!options.includes(name)) return { ok: false, reason: `Agent is one of ${options.join(', ')}.` };
  const set = assignAgent(context, number, name);
  return set.ok ? { ok: true, agent: name } : { ok: false, reason: set.reason };
}

export async function status(context, [number, name, ...flags]) {
  if (!STEP_STATUS.includes(name)) return { ok: false, reason: `Status is one of ${STEP_STATUS.join(', ')}.` };
  const testOn = testOnFlag(flags);
  if (testOn.reason) return { ok: false, reason: testOn.reason };
  if (name === 'readytest') return queueForTest(context, number, testOn.value);
  const moved = await moveTask(context, number, name);
  const ledger = name === 'cancelled' && moved.board ? { ledger: markTask(number, { lock: context.ledgerLock }) } : {};
  return { ok: moved.board, row: moved.row, ...ledger, ...(moved.archived ? { archived: true, reason: ARCHIVED_REASON } : {}), ...(moved.agent ? { agent: moved.agent } : {}), ...(testOn.value ? { testOn: assignTestOn(context, number, testOn.value, moved.opened) } : {}) };
}

export async function depend(context, [issue, blocker, ...rest]) {
  const number = (text) => /^[1-9]\d*$/.test(text ?? '');
  const usage = { ok: false, reason: 'Name two different issues: depend <issue> <blocking issue>.' };
  if (!number(issue)) return usage;
  const oneWait = { ok: false, reason: 'Name one thing to wait for: depend <issue> <issue address> or depend <issue> --until "<date and time>".' };
  if (blocker === '--until') return rest.length === 1 ? recordUntil(context, issue, rest[0]) : oneWait;
  if (isAddress(blocker)) return rest.length === 0 ? recordWait(context, issue, blocker) : oneWait;
  if (!number(blocker) || issue === blocker) return usage;
  return rest.length === 0 ? setDependency(context.root, issue, blocker) : oneWait;
}

export async function limit(context, args) {
  try {
    if (args.length > 0) applyThresholdArgs(args);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
  await reportLimits(context.service);
  return { ok: true, ...readLimits() };
}
