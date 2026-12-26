// The step `launch`: prepares the launch of an agent on a task, and records its start and its end.

import { config } from '../../config/active.mjs';
import { callOf } from './args.mjs';
import { prepareLaunch } from './prepare.mjs';
import { recordEnd, recordStart } from './record.mjs';

const OFF = 'flow.launch is off in autopilot.config.json: start the agent by Tokens, with round before it when it is one.';

export function launchStep(context, args) {
  if (!config().flow.launch) return { ok: false, reason: OFF };
  const { reason, ...call } = callOf(args);
  if (reason) return { ok: false, reason };
  if (call.ended) return recordEnd(context, call);
  return call.started ? recordStart(context, call) : prepareLaunch(context, call);
}
