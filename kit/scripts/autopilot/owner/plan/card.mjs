// The plan card in the bot: `plan <parent> --propose --ru-file <file>` sends the whole text of the plan in Russian in notices and then the card, keeping what the card showed, and the owner's press on that card turns into the agreement record once, or is listed when declined.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { openState, updateState } from '../../service/state.mjs';
import { sendInOrder } from './notices/send.mjs';
import { agreedAt, agreementsOf, recordText } from './record.mjs';
import { hashOf } from './sections.mjs';

const MILESTONE_LIMIT = 50;
const TASK_LIMIT = 20;
const NUMBER_LIMIT = 999_999_999;
export const CARD_REFUSED = 'The service would refuse the card, so nothing was sent: ';

const isEntry = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isNumber = (value) => Number.isInteger(value) && value > 0 && value <= NUMBER_LIMIT;

const proposalsOf = (data) => (isEntry(data.planProposals) ? data.planProposals : {});

const keyOf = (tasks) => tasks.map((task) => `${task.number} ${task.role}/${task.slug} ${task.shown ?? task.hash}`).sort().join('\n');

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

const milestoneOf = ({ milestone }) => {
  const title = (milestone ?? '').trim().slice(0, MILESTONE_LIMIT).trim();
  return title ? { milestone: title } : {};
};

/** The reason a card cannot hold as many `tasks` as the plan has, or null. */
export const tooManyTasks = ({ tasks }) => (tasks.length > TASK_LIMIT ? `${CARD_REFUSED}tasks: the plan has ${tasks.length} tasks, and a card takes at most ${TASK_LIMIT}.` : null);

const takesNoPlans = ({ host }, plan) => (host
  ? `The service does not take plans yet, and a hosted session records no agreement from its chat: ask the owner to update the service and then run plan ${plan} --propose again, or to agree the plan in the editor chat.`
  : `The service does not take plans yet: agree the plan in the chat with plan ${plan} --agreed-in-chat.`);

/** The version an Agree on the card just answered stores: one past the newest agreed version, read once the older cards of the plan are stale, or null when it cannot be read. */
async function versionOfCard(service, plan) {
  try {
    const newest = await service.readPlan(plan);
    return newest?.plan === plan && isNumber(newest.version) ? newest.version + 1 : null;
  } catch (error) {
    return error.status === 404 ? 1 : null;
  }
}

/** Sends the `notices` in order, then the card of `snapshot` through `POST /api/plans`, and keeps the version, the Plan hash and each task with `hash`, that of its Done when on GitHub, `shown`, that of its text on the card, its `ownerPaths` and those of them the card showed as `securityPaths`. */
export async function proposePlan(context, snapshot, notices) {
  const { told, toldReason, missed } = await sendInOrder(context.service, notices);
  if (!told) return { ok: false, reason: `${missed}, so no card was sent: ${toldReason}` };
  const tasks = snapshot.tasks.map(({ number, role, slug, doneWhen }) => ({ issue: number, role, slug, doneWhen }));
  forgetProposal(context, snapshot.number);
  let posted;
  try {
    posted = await context.service.postPlan({ plan: snapshot.number, ...milestoneOf(snapshot), tasks });
  } catch (error) {
    if (error.status === 404) return { ok: false, reason: takesNoPlans(context, snapshot.number) };
    throw error;
  }
  const version = await versionOfCard(context.service, snapshot.number);
  if (version === null) return { ok: false, reason: `The card of plan ${snapshot.number} was sent, but the service did not say which version it agreed last, so a press on the card will not be recorded: propose it again with plan ${snapshot.number} --propose.` };
  keepProposal(context, snapshot.number, { version, plan: snapshot.plan.hash, tasks: snapshot.tasks.map(({ number, role, slug, hash, doneWhen, ownerPaths, securityPaths }) => ({ number, role, slug, hash, shown: hashOf(doneWhen), ...(ownerPaths ? { ownerPaths } : {}), ...(securityPaths ? { securityPaths } : {}) })) });
  return { ok: true, plan: snapshot.number, version, card: posted.card };
}

const notRecorded = (plan, serviceVersion, why) => ({ plan, serviceVersion, recorded: false, reason: `${why}: propose it again with plan ${plan} --propose.` });

async function agreedTasks(context, plan, version) {
  const agreed = await context.service.readPlan(plan, version);
  if (agreed?.plan !== plan || agreed?.version !== version || !Array.isArray(agreed.tasks)) return null;
  return agreed.tasks.map(({ issue, role, slug, doneWhen }) => ({ number: issue, role, slug, shown: hashOf(doneWhen) }));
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
  const body = recordText({ version: next, by: 'bot', serviceVersion: version, at: agreedAt(Date.parse(event.at)), plan: kept.plan, tasks: kept.tasks });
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
