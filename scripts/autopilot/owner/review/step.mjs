// The step `reviewer <issue>`: who reviews the committed change of a task, worked out from its diff and the configuration on origin/main.

import { taskOf } from '../../checks/step.mjs';
import { worktreeRefusal } from '../../push/task.mjs';
import { git } from '../../shell.mjs';
import { fetchOrigin } from '../merge/review.mjs';
import { reviewRequired } from '../merge/setting.mjs';
import { reviewerOf } from './who.mjs';

const USAGE = 'Usage: reviewer <issue>';
const OFF = 'flow.review is off in autopilot.config.json: the Lead decides by The light path.';

export async function reviewerStep(context, [number, ...rest]) {
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length > 0) return { ok: false, reason: USAGE };
  const { root } = context;
  const failure = fetchOrigin(root);
  if (!reviewRequired(root)) return { ok: false, reason: OFF };
  if (failure) return { ok: false, reason: `origin could not be fetched, so who reviews the change cannot be told: ${failure}` };
  const issue = Number(number);
  const { task, unread } = taskOf(context, issue);
  const refusal = unread ? `The task of issue ${issue} could not be read: ${unread}` : worktreeRefusal(issue, task);
  if (refusal) return { ok: false, reason: refusal };
  const head = git(['rev-parse', 'HEAD'], task.worktree);
  return { ok: true, issue, head, ...reviewerOf(root, head) };
}
