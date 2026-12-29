// The way `plan <parent> --refined --judged <file> --ru-file <file>`: the tasks of an agreed plan whose Done when was made more exact before their work stay in it, once a fresh reviewer found the new text the same as the agreed one and the bot took both texts and the reason.

import { issuePath, restWrite } from '../../../gh-rest/rest.mjs';
import { tellWhole } from '../notices/send.mjs';
import { agreedAt } from '../record.mjs';
import { snapshotOf } from '../snapshot.mjs';
import { judgedReason } from './judged.mjs';
import { refinedAgreementOf, refinedText } from './record.mjs';
import { refinedNotices, sourceOf } from './russian.mjs';
import { sameLines, standingOf } from './standing.mjs';
import { workReason } from './work.mjs';

const refusal = (reason) => ({ ok: false, reason });

const goesToOwner = (what, parent, version) => `${what} changed after version ${version} was agreed, which no refinement carries: put it back, or the owner agrees it with plan ${parent} --propose.`;

function taskReason(root, parent, version, task, agreed) {
  if (!agreed) return `Issue ${task.number} is split out of no agreed task, so there is no agreed text to compare it with: the owner agrees it with plan ${parent} --propose.`;
  if (!sameLines(task, agreed)) return goesToOwner(`The Role, Slug or Owner paths line of issue ${task.number}`, parent, version);
  return workReason(root, parent, task);
}

/** The open tasks of `snapshot` that `agreement` does not hold as they read now, each with the hash `agreed`, or the `reason` one of them may not be refined. */
function rewordedOf(root, snapshot, agreement) {
  const { number: parent, tasks } = snapshot;
  const { version } = agreement;
  if (snapshot.plan.hash !== agreement.plan) return { reason: goesToOwner(`The Plan of issue ${parent}`, parent, version) };
  const outside = tasks.filter((task) => task.open && standingOf(agreement, task).reason);
  if (outside.length === 0) return { reason: `Version ${version} of plan ${parent} or a refinement of it holds every open task as it reads now, so there is nothing to record.` };
  const agreedOf = ({ number }) => agreement.tasks.find((task) => task.number === number);
  for (const task of outside) {
    const reason = taskReason(root, parent, version, task, agreedOf(task));
    if (reason) return { reason };
  }
  return { reworded: outside.map((task) => ({ ...task, agreed: agreedOf(task).hash })) };
}

/** Records the refinement of plan `number` as a comment on it, or answers why nothing was recorded, with `source` when a file does not fit; `files` holds the paths `judged` and `russian`, null for one not given. */
export async function refine(context, number, files) {
  const { root, service } = context;
  const snapshot = snapshotOf(root, number);
  if (snapshot.reason) return refusal(snapshot.reason);
  const agreement = refinedAgreementOf(root, number);
  if (!agreement) return refusal(`Issue ${number} has no agreed plan to refine: the owner agrees it with plan ${number} --propose.`);
  const { reason, reworded } = rewordedOf(root, snapshot, agreement);
  if (reason) return refusal(reason);
  const { version, plan, refinements } = agreement;
  const change = Math.max(0, ...refinements.map((record) => record.change)) + 1;
  const unjudged = judgedReason(number, reworded, files.judged);
  const { reason: unfit, notices } = unjudged ? { reason: unjudged } : refinedNotices(snapshot, { version, change }, reworded, files.russian);
  if (unfit) return { ...refusal(unfit), source: sourceOf(agreement, reworded) };
  const { told, toldReason } = await tellWhole(service, notices);
  if (!told) return refusal(`The bot did not take the whole text, so the refinement is not recorded: ${toldReason}`);
  const at = agreedAt((context.now ?? Date.now)());
  restWrite(root, 'POST', issuePath(number, '/comments'), { body: refinedText({ version, change, at, plan, reworded }) });
  return { ok: true, plan: number, version, change, reworded: reworded.map((task) => task.number), split: [], told };
}
