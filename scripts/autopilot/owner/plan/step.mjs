// The step `plan`: `plan <parent> --agreed-in-chat` records the owner's agreement given in the chat on the parent and tells the owner in the bot, `plan <parent> --propose` sends the plan to the owner to agree in the bot, and `plan --task N` says whether task N is inside the newest agreed version.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { toldOwner } from '../../service/api.mjs';
import { text } from '../../service/texts.mjs';
import { proposePlan } from './card.mjs';
import { agreedAt, agreementsOf, agreesWith, recordText } from './record.mjs';
import { snapshotOf } from './snapshot.mjs';
import { taskInPlan } from './task.mjs';

const USAGE = 'Usage: plan <parent> --agreed-in-chat, plan <parent> --propose, or plan --task <issue>.';
const NUMBER = /^[1-9]\d{0,8}$/;
export const NOTICE_PLAN_LIMIT = 3500;

const refusal = (reason) => ({ ok: false, reason });

const cut = (plan) => (plan.length > NOTICE_PLAN_LIMIT ? `${plan.slice(0, NOTICE_PLAN_LIMIT)}...` : plan);

/** The text of the notice that tells the owner in the bot of an agreement: the link first, then the plan cut at the limit. */
export const agreementNotice = (snapshot, version) => text('planAgreedInChat', { link: snapshot.url, title: snapshot.title, version, tasks: snapshot.tasks.length, plan: cut(snapshot.plan.text) });

/** `plan` in parts of at most the limit, each ending at a line break when one falls in its second half, so that the parts joined are `plan`. */
export function partsOf(plan) {
  const parts = [];
  let rest = plan;
  while (rest.length > NOTICE_PLAN_LIMIT) {
    const lineEnd = rest.lastIndexOf('\n', NOTICE_PLAN_LIMIT - 1) + 1;
    const end = lineEnd > NOTICE_PLAN_LIMIT / 2 ? lineEnd : NOTICE_PLAN_LIMIT;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  return [...parts, rest];
}

/** The notices that carry a proposed plan to the bot ahead of its card: the whole plan, one notice per part, each naming its place when there are several. */
export function proposalNotices(snapshot) {
  const head = { link: snapshot.url, title: snapshot.title, tasks: snapshot.tasks.length };
  const parts = partsOf(snapshot.plan.text);
  if (parts.length === 1) return [text('planProposed', { ...head, plan: parts[0] })];
  return parts.map((plan, index) => text('planProposedPart', { ...head, part: index + 1, parts: parts.length, plan }));
}

async function again(service, snapshot, version) {
  const { told, toldReason } = await toldOwner(service, agreementNotice(snapshot, version));
  return { ok: true, version, again: true, ...(told ? {} : { told, toldReason }) };
}

async function agreedInChat(context, number) {
  if (context.host) return refusal(`A hosted session has no owner in its chat: send the plan with plan ${number} --propose.`);
  const snapshot = snapshotOf(context.root, number);
  if (snapshot.reason) return refusal(snapshot.reason);
  const records = agreementsOf(context.root, number);
  const newest = records.at(-1);
  if (newest && agreesWith(newest, snapshot)) return again(context.service, snapshot, newest.version);
  const version = Math.max(0, ...records.map((record) => record.version)) + 1;
  const at = agreedAt((context.now ?? Date.now)());
  restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: recordText({ version, by: 'chat', at, plan: snapshot.plan.hash, tasks: snapshot.tasks }) });
  return { ok: true, plan: number, version, tasks: snapshot.tasks.length, ...(await toldOwner(context.service, agreementNotice(snapshot, version))) };
}

async function propose(context, number) {
  const snapshot = snapshotOf(context.root, number);
  return snapshot.reason ? refusal(snapshot.reason) : proposePlan(context, snapshot, proposalNotices(snapshot));
}

export async function planStep(context, args) {
  try {
    if (args[0] === '--task') return args.length === 2 && NUMBER.test(args[1]) ? taskInPlan(context.root, Number(args[1])) : refusal(USAGE);
    const [number, flag, ...rest] = args;
    if (!NUMBER.test(number ?? '') || rest.length > 0) return refusal(USAGE);
    if (flag === '--propose') return await propose(context, Number(number));
    return flag === '--agreed-in-chat' ? await agreedInChat(context, Number(number)) : refusal(USAGE);
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
