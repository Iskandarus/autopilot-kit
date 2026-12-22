// The plan card in the bot: `plan <parent> --propose` sends the whole text of the plan in notices and then the card, keeping what the card showed, and the owner's press on that card turns into the agreement record once, or is listed when declined.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { toldOwner } from '../../service/api.mjs';
import { openState, updateState } from '../../service/state.mjs';
import { agreedAt, agreementsOf, recordText } from './record.mjs';
import { hashOf } from './sections.mjs';

const MILESTONE_LIMIT = 50;
const TASK_LIMIT = 20;
const DONE_WHEN_LIMIT = 3000;
const NUMBER_LIMIT = 999_999_999;

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isNumber = (value) => Number.isInteger(value) && value > 0 && value <= NUMBER_LIMIT;

const proposalsOf = (data) => (isEntry(data.planProposals) ? data.planProposals : {});

const keyOf = (tasks) => tasks.map((task) => `${task.number} ${task.role}/${task.slug} ${task.hash}`).sort().join('\n');

function keepProposal(context, plan, proposal) {
  updateState(context.stateDir, (data) => {
    data.planProposals = { ...proposalsOf(data), [String(plan)]: proposal };
  }, context.stateLock);
}

function forgetProposal(context, plan) {
  updateState(context.stateDir, (data) => {
    const rest = { ...proposalsOf(data) };
    delete rest[String(plan)];
    if (Object.keys(rest).length > 0) data.planProposals = rest;
    else delete data.planProposals;
  }, context.stateLock);
}

const proposalOf = (context, plan) => {
  const kept = proposalsOf(openState(context.stateDir, context.stateLock).data)[String(plan)];
  return isEntry(kept) ? kept : null;
};

const milestoneOf = ({ milestone }) => (milestone ?? '').trim().slice(0, MILESTONE_LIMIT).trim() || 'none';

const lengthOf = (value) => [...value.trim()].length;

/** The field of `snapshot` the service would refuse on a card, named as the service names it, or null; the milestone is fitted, not refused. */
function misfitOf({ tasks }) {
  if (tasks.length > TASK_LIMIT) return `tasks: the plan has ${tasks.length} tasks, and a card takes at most ${TASK_LIMIT}.`;
  const index = tasks.findIndex(({ doneWhen }) => lengthOf(doneWhen) === 0 || lengthOf(doneWhen) > DONE_WHEN_LIMIT);
  return index === -1 ? null : `tasks[${index}].doneWhen: the Done when of ${tasks[index].number} has ${lengthOf(tasks[index].doneWhen)} characters, and a card takes 1 to ${DONE_WHEN_LIMIT}.`;
}

/** The version an Agree on the card just answered stores: one past the newest agreed version, read once the older cards of the plan are stale, or null when it cannot be read. */
async function versionOfCard(service, plan) {
  try {
    const newest = await service.readPlan(plan);
    return newest?.plan === plan && isNumber(newest.version) ? newest.version + 1 : null;
  } catch (error) {
    return error.status === 404 ? 1 : null;
  }
}

const partName = (index, parts) => (parts === 1 ? "The plan's text" : `Part ${index + 1} of ${parts} of the plan's text`);

/** Sends the `notices` in order, then the card of `snapshot` through `POST /api/plans`, and keeps the version, the Plan hash and the tasks it showed. */
export async function proposePlan(context, snapshot, notices) {
  const misfit = misfitOf(snapshot);
  if (misfit) return { ok: false, reason: `The service would refuse the card, so nothing was sent: ${misfit}` };
  for (const [index, notice] of notices.entries()) {
    const { told, toldReason } = await toldOwner(context.service, notice);
    if (!told) return { ok: false, reason: `${partName(index, notices.length)} did not reach the bot, so no card was sent: ${toldReason}` };
  }
  const tasks = snapshot.tasks.map(({ number, role, slug, doneWhen }) => ({ issue: number, role, slug, doneWhen }));
  forgetProposal(context, snapshot.number);
  let posted;
  try {
    posted = await context.service.postPlan({ plan: snapshot.number, milestone: milestoneOf(snapshot), tasks });
  } catch (error) {
    if (error.status === 404) return { ok: false, reason: `The service does not take plans yet: agree the plan in the chat with plan ${snapshot.number} --agreed-in-chat.` };
    throw error;
  }
  const version = await versionOfCard(context.service, snapshot.number);
  if (version === null) return { ok: false, reason: `The card of plan ${snapshot.number} was sent, but the service did not say which version it agreed last, so a press on the card will not be recorded: propose it again with plan ${snapshot.number} --propose.` };
  keepProposal(context, snapshot.number, { version, plan: snapshot.plan.hash, tasks: snapshot.tasks.map(({ number, role, slug, hash }) => ({ number, role, slug, hash })) });
  return { ok: true, plan: snapshot.number, version, card: posted.card };
}

const notRecorded = (plan, serviceVersion, why) => ({ plan, serviceVersion, recorded: false, reason: `${why}: propose it again with plan ${plan} --propose.` });

async function agreedTasks(context, plan, version) {
  const agreed = await context.service.readPlan(plan, version);
  if (agreed?.plan !== plan || agreed?.version !== version || !Array.isArray(agreed.tasks)) return null;
  return agreed.tasks.map(({ issue, role, slug, doneWhen }) => ({ number: issue, role, slug, hash: hashOf(doneWhen) }));
}

/** Turns the owner's Agree on the card of a plan into its record on the parent, once: `{plan, version, serviceVersion}`, or `recorded: false` with `reason` when the press is not of the card kept here. */
export async function takeAgreement(context, event) {
  const { plan, version } = event.data ?? {};
  if (!isNumber(plan) || !isNumber(version)) throw new Error('The plan_agreed event names no plan and version.');
  const kept = proposalOf(context, plan);
  const records = agreementsOf(context.root, plan);
  const done = records.find((record) => record.by === 'bot' && record.serviceVersion === version);
  if (done && kept?.version === version) forgetProposal(context, plan);
  if (done) return { plan, version: done.version, serviceVersion: version };
  if (kept?.version !== version) return notRecorded(plan, version, `No card of version ${version} of plan ${plan} was proposed from here`);
  const tasks = await agreedTasks(context, plan, version);
  if (!tasks || keyOf(tasks) !== keyOf(kept.tasks)) return notRecorded(plan, version, `The tasks the service agreed are not the ones the card of plan ${plan} showed`);
  const next = Math.max(0, ...records.map((record) => record.version)) + 1;
  const body = recordText({ version: next, by: 'bot', serviceVersion: version, at: agreedAt(Date.parse(event.at)), plan: kept.plan, tasks });
  restWrite(context.root, 'POST', issuePath(plan, '/comments'), { body });
  forgetProposal(context, plan);
  return { plan, version: next, serviceVersion: version };
}

/** Forgets the card of a plan the owner declined and answers its entry `{plan}`. */
export function takeDecline(context, event) {
  const { plan } = event.data ?? {};
  if (!isNumber(plan)) throw new Error('The plan_declined event names no plan.');
  forgetProposal(context, plan);
  return { plan };
}
