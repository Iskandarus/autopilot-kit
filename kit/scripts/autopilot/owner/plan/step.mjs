// The step `plan`: `plan <parent> --agreed-in-chat` records the owner's agreement given in the chat on the parent and tells the owner in the bot, `plan <parent> --propose --ru-file <file>` sends the plan in Russian to the owner to agree in the bot, and `plan --task N` says whether task N is inside the newest agreed version.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { toldOwner } from '../../service/api.mjs';
import { text } from '../../service/texts.mjs';
import { proposePlan, tooManyTasks } from './card.mjs';
import { agreedAt, agreementsOf, agreesWith, recordText } from './record.mjs';
import { russianOf } from './russian.mjs';
import { outsideReason } from './sections.mjs';
import { snapshotOf } from './snapshot.mjs';
import { taskInPlan } from './task.mjs';

const USAGE = 'Usage: plan <parent> --agreed-in-chat, plan <parent> --propose --ru-file <file>, or plan --task <issue>.';
const NUMBER = /^[1-9]\d{0,8}$/;
const RU_FILE = '--ru-file';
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

async function propose(context, number, file) {
  const snapshot = snapshotOf(context.root, number);
  const unfit = snapshot.reason ?? tooManyTasks(snapshot) ?? outsideReason(number, snapshot.plan.text);
  if (unfit) return refusal(unfit);
  const russian = russianOf(snapshot, file);
  return russian.reason ? { ok: false, ...russian } : proposePlan(context, russian, proposalNotices(russian));
}

/** `{words, file}`: `args` without `--ru-file <file>` and its file, null when it is not given, or null when the flag has no value or comes twice. */
function splitRuFile(args) {
  const at = args.indexOf(RU_FILE);
  if (at === -1) return { words: args, file: null };
  const file = args[at + 1] ?? '';
  const words = args.toSpliced(at, 2);
  return file.trim() === '' || file.startsWith('--') || words.includes(RU_FILE) ? null : { words, file };
}

export async function planStep(context, args) {
  try {
    const split = splitRuFile(args);
    if (!split || (split.file !== null && split.words[1] !== '--propose')) return refusal(USAGE);
    const { words, file } = split;
    if (words[0] === '--task') return words.length === 2 && NUMBER.test(words[1]) ? taskInPlan(context.root, Number(words[1])) : refusal(USAGE);
    const [number, flag, ...rest] = words;
    if (!NUMBER.test(number ?? '') || rest.length > 0) return refusal(USAGE);
    if (flag === '--propose') return await propose(context, Number(number), file);
    return flag === '--agreed-in-chat' ? await agreedInChat(context, Number(number)) : refusal(USAGE);
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
