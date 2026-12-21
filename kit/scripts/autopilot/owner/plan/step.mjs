// The step `plan`: `plan <parent> --agreed-in-chat` records the owner's agreement given in the chat on the parent and tells the owner in the bot, and `plan --task N` says whether task N is inside the newest agreed version.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { text } from '../../service/texts.mjs';
import { agreedAt, agreementsOf, agreesWith, recordText } from './record.mjs';
import { snapshotOf } from './snapshot.mjs';
import { taskInPlan } from './task.mjs';

const USAGE = 'Usage: plan <parent> --agreed-in-chat, or plan --task <issue>.';
const NUMBER = /^[1-9]\d{0,8}$/;
export const NOTICE_PLAN_LIMIT = 3500;

const refusal = (reason) => ({ ok: false, reason });

const cut = (plan) => (plan.length > NOTICE_PLAN_LIMIT ? `${plan.slice(0, NOTICE_PLAN_LIMIT)}...` : plan);

/** The text of the notice that tells the owner in the bot of an agreement: the link first, then the plan cut at the limit. */
export const agreementNotice = (snapshot, version) => text('planAgreedInChat', { link: snapshot.url, title: snapshot.title, version, tasks: snapshot.tasks.length, plan: cut(snapshot.plan.text) });

async function told(service, notice) {
  if (!service) return { told: false, toldReason: 'No service is connected, so the bot was not told.' };
  const sent = await service.notify(notice).catch(() => 'failed');
  if (sent === 'sent') return { told: true };
  return { told: false, toldReason: sent === 'missing' ? 'The service has no /api/notices yet.' : 'The service did not take the notice.' };
}

async function agreedInChat(context, number) {
  if (context.host) return refusal(`A hosted session has no owner in its chat: send the plan with plan ${number} --propose.`);
  const snapshot = snapshotOf(context.root, number);
  if (snapshot.reason) return refusal(snapshot.reason);
  const records = agreementsOf(context.root, number);
  const newest = records.at(-1);
  if (newest && agreesWith(newest, snapshot)) return { ok: true, version: newest.version, again: true };
  const version = Math.max(0, ...records.map((record) => record.version)) + 1;
  const at = agreedAt((context.now ?? Date.now)());
  restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: recordText({ version, by: 'chat', at, plan: snapshot.plan.hash, tasks: snapshot.tasks }) });
  return { ok: true, plan: number, version, tasks: snapshot.tasks.length, ...(await told(context.service, agreementNotice(snapshot, version))) };
}

export async function planStep(context, args) {
  try {
    if (args[0] === '--task') return args.length === 2 && NUMBER.test(args[1]) ? taskInPlan(context.root, Number(args[1])) : refusal(USAGE);
    const [number, flag, ...rest] = args;
    if (!NUMBER.test(number ?? '') || flag !== '--agreed-in-chat' || rest.length > 0) return refusal(USAGE);
    return await agreedInChat(context, Number(number));
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
