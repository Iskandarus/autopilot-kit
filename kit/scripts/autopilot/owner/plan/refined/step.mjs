// The way `plan <parent> --refined --judged <file> --ru-file <file>`: the tasks of an agreed plan whose Done when was made more exact before their work stay in it, and those split out of one join it, once a fresh reviewer found the new texts the same as the agreed one and the bot took them all with the reason.

import { issuePath, restWrite } from '../../../gh-rest/rest.mjs';
import { reasonOf } from '../../../issues/args.mjs';
import { tellWhole } from '../notices/send.mjs';
import { agreedAt } from '../record.mjs';
import { snapshotOf } from '../snapshot.mjs';
import { judgedTasks } from './judged.mjs';
import { refinedAgreementOf, refinedText } from './record.mjs';
import { refinedNotices, sourceOf } from './russian.mjs';
import { noSource } from './split.mjs';
import { agreedIn, isAsRecorded, isHeldPart, refinementOf, sameLines, standingOf } from './standing.mjs';
import { workReason } from './work.mjs';

const refusal = (reason) => ({ ok: false, reason });

const isChanged = (agreement, { number, hash }) => hash !== agreedIn(agreement, number)?.hash;

const goesToOwner = (what, parent, version) => `${what} changed after version ${version} was agreed, which no refinement carries: put it back, or the owner agrees it with plan ${parent} --propose.`;

/** Those of the plan's tasks a judgement can hold: the ones `outside` it, and the ones that stand but belong with a part outside, as its source or as another part of that. */
function judgeable({ agreement, tasks, outside, readTask }) {
  const sourceOfPart = ({ number }) => refinementOf(agreement, number)?.from;
  const sources = outside.map(sourceOfPart).filter(Boolean);
  const belongs = (task) => sources.includes(task.number) || sources.includes(sourceOfPart(task));
  const stands = (task) => !standingOf(agreement, task, readTask).reason;
  return tasks.filter((task) => outside.includes(task) || (isChanged(agreement, task) && belongs(task) && stands(task)));
}

/** The plan `snapshot` against its `agreement`: `outside`, its open tasks the plan does not hold as they read now, and `source`, the hashes of the tasks a judgement of them can hold, or the `reason` one of them may not be refined. */
function scopeOf(root, snapshot, agreement) {
  const { number: parent, tasks } = snapshot;
  const { version } = agreement;
  if (snapshot.plan.hash !== agreement.plan) return { reason: goesToOwner(`The Plan of issue ${parent}`, parent, version) };
  const readTask = (number) => tasks.find((task) => task.number === number) ?? { number };
  const outside = tasks.filter((task) => task.open && standingOf(agreement, task, readTask).reason);
  if (outside.length === 0) return { reason: `Version ${version} of plan ${parent} or a refinement of it holds every open task as it reads now, so there is nothing to record.` };
  const hasSource = tasks.some((task) => agreedIn(agreement, task.number) && isChanged(agreement, task));
  for (const task of outside) {
    const agreed = agreedIn(agreement, task.number);
    if (!agreed && !hasSource) return { reason: noSource(parent, task.number) };
    const held = agreed ?? refinementOf(agreement, task.number);
    if (held && !sameLines(task, held)) return { reason: goesToOwner(`The Role, Slug or Owner paths line of issue ${task.number}`, parent, version) };
    const begun = isHeldPart(agreement, task.number) && isAsRecorded(agreement, task) ? null : workReason(root, parent, task);
    if (begun) return { reason: begun };
  }
  const scope = { root, agreement, tasks, readTask, outside };
  return { ...scope, source: sourceOf(agreement, judgeable(scope).map((task) => ({ ...task, agreed: agreedIn(agreement, task.number)?.hash }))) };
}

/** The `split` tasks with those of their owner paths the owner was shown as security paths for their source. */
const withSecurityPaths = (agreement, split) => split.map((task) => {
  const securityPaths = (agreedIn(agreement, task.from).securityPaths ?? []).filter((entry) => task.ownerPaths?.includes(entry));
  return securityPaths.length > 0 ? { ...task, securityPaths } : task;
});

const numbersOf = (tasks) => tasks.map(({ number }) => number);

/** Records the refinement of plan `number` as a comment on it, or answers why nothing was recorded, with `source` when a file does not fit; `files` holds the paths `judged` and `russian`, null for one not given. */
export async function refine(context, number, files) {
  const { root, service } = context;
  const snapshot = snapshotOf(root, number);
  if (snapshot.reason) return refusal(snapshot.reason);
  const agreement = refinedAgreementOf(root, number);
  if (!agreement) return refusal(`Issue ${number} has no agreed plan to refine: the owner agrees it with plan ${number} --propose.`);
  const scope = scopeOf(root, snapshot, agreement);
  if (scope.reason) return refusal(scope.reason);
  const { version, plan, refinements } = agreement;
  const change = Math.max(0, ...refinements.map((record) => record.change)) + 1;
  const { reason: unjudged, reworded, split } = judgedTasks(number, scope, files.judged);
  if (unjudged) return { ...refusal(unjudged), source: scope.source };
  const joining = withSecurityPaths(agreement, split);
  const { reason: unfit, notices } = refinedNotices(snapshot, { version, change }, { reworded, split: joining }, files.russian);
  if (unfit) return { ...refusal(unfit), source: scope.source };
  const { told, toldReason } = await tellWhole(service, notices);
  if (!told) return refusal(`The bot did not take the whole text, so the refinement is not recorded: ${toldReason}`);
  const at = agreedAt((context.now ?? Date.now)());
  try {
    restWrite(root, 'POST', issuePath(number, '/comments'), { body: refinedText({ version, change, at, plan, reworded, split }) });
  } catch (error) {
    return refusal(`The bot got the whole text, but GitHub did not confirm the comment, so whether the refinement is recorded is not known: make the same call again. When the comment is there, it answers that there is nothing to record; when it is not, it sends the text again and posts it. ${reasonOf(error)}`);
  }
  return { ok: true, plan: number, version, change, reworded: numbersOf(reworded), split: numbersOf(split), told };
}
