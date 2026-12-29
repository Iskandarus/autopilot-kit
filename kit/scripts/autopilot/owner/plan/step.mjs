// The step `plan`: `plan <parent> --agreed-in-chat --ru-file <file>` records the owner's agreement given in the chat on the parent and sends the plan in Russian to the bot, before the record when a task names owner paths, `plan <parent> --propose --ru-file <file>` sends the plan in Russian to the owner to agree in the bot, `plan <parent> --refined --judged <file> --ru-file <file>` keeps tasks made more exact before their work in the agreed plan, and `plan --task N` says whether task N is inside the newest agreed version.

import { issuePath, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { text } from '../../service/texts.mjs';
import { mergedEntryCheck } from '../merge/setting.mjs';
import { proposePlan, tooManyTasks } from './card.mjs';
import { tellWhole } from './notices/send.mjs';
import { noticesOf } from './notices/split.mjs';
import { agreedAt, agreementsOf, agreesWith, recordText } from './record.mjs';
import { refinedAgreementOf } from './refined/record.mjs';
import { refine } from './refined/step.mjs';
import { russianForCard, russianOf } from './russian.mjs';
import { outsideReason } from './sections.mjs';
import { snapshotOf } from './snapshot.mjs';
import { taskInPlan } from './task.mjs';

const USAGE = 'Usage: plan <parent> --agreed-in-chat --ru-file <file>, plan <parent> --propose --ru-file <file>, plan <parent> --refined --judged <file> --ru-file <file>, or plan --task <issue>.';
const NUMBER = /^[1-9]\d{0,8}$/;
const RU_FILE = '--ru-file';
const JUDGED = '--judged';
const FILES = { '--agreed-in-chat': [RU_FILE], '--propose': [RU_FILE], '--refined': [RU_FILE, JUDGED] };

const refusal = (reason) => ({ ok: false, reason });

/** The notices that carry the whole text of a plan in Russian, each headed by the text of the key `alone`, or of `inParts` with its place when there are several. */
function noticesUnder(russian, { alone, inParts, ...more }) {
  const head = { link: russian.url, title: russian.title, tasks: russian.tasks.length, plan: '', ...more };
  return noticesOf(russian.plan.text, (part, parts) => (parts === 1 ? text(alone, head) : text(inParts, { ...head, part, parts })));
}

const proposalNotices = (russian) => noticesUnder(russian, { alone: 'planProposed', inParts: 'planProposedPart' });

const agreementNotices = (russian, version) => noticesUnder(russian, { alone: 'planAgreedInChat', inParts: 'planAgreedInChatPart', version });

/** The `snapshot` with the `securityPaths` among the owner paths of each task that names some, or the `reason` the owner cannot agree one of them with the plan; the configuration on origin/main is read only when some task names an owner path. */
function withSecurityPaths(root, snapshot) {
  const { tasks } = snapshot;
  const named = tasks.flatMap(({ number, ownerPaths = [] }) => ownerPaths.map((entry) => ({ number, entry })));
  if (named.length === 0) return snapshot;
  const checkOf = mergedEntryCheck(root);
  const checked = named.map(({ number, entry }) => ({ number, entry, ...checkOf(entry) }));
  const kept = checked.find(({ ownerOnly }) => ownerOnly);
  if (kept) return { reason: `Issue ${kept.number} names the owner path ${kept.entry}, which is or holds a path only the owner merges (${kept.ownerOnly.group}: ${kept.ownerOnly.entry}): take it out of its Owner paths line` };
  const uncovered = checked.find(({ covered }) => !covered);
  if (uncovered) return { reason: `Issue ${uncovered.number} names the owner path ${uncovered.entry}, which no entry of autoMerge.ownerPaths on origin/main covers: name an entry of that list or a path inside one` };
  const securityOf = (task) => checked.filter(({ number, security }) => number === task.number && security).map(({ entry }) => entry);
  return { ...snapshot, tasks: tasks.map((task) => (securityOf(task).length > 0 ? { ...task, securityPaths: securityOf(task) } : task)) };
}

async function agreedInChat(context, number, file) {
  if (context.host) return refusal(`The kit cannot tell the owner's words in a hosted session from the prompt of its host, so no agreement is recorded from this chat: send the plan with plan ${number} --propose, and the owner agrees it in the bot.`);
  const plan = snapshotOf(context.root, number);
  const unfit = plan.reason ?? outsideReason(number, plan.plan.text);
  if (unfit) return refusal(unfit);
  const snapshot = withSecurityPaths(context.root, plan);
  if (snapshot.reason) return refusal(snapshot.reason);
  const russian = russianOf(snapshot, file);
  if (russian.reason) return { ok: false, ...russian };
  const newest = refinedAgreementOf(context.root, number);
  if (newest?.refinements.length === 0 && agreesWith(newest, snapshot)) {
    const { told, toldReason } = await tellWhole(context.service, agreementNotices(russian, newest.version));
    return { ok: true, version: newest.version, again: true, ...(told ? {} : { told, toldReason }) };
  }
  const version = Math.max(0, ...agreementsOf(context.root, number).map((record) => record.version)) + 1;
  const notices = agreementNotices(russian, version);
  const toldBefore = snapshot.tasks.some(({ ownerPaths }) => ownerPaths) ? await tellWhole(context.service, notices) : null;
  if (toldBefore?.told === false) return refusal(`The plan names owner paths and the bot did not take its whole text, so the agreement is not recorded: ${toldBefore.toldReason}`);
  const at = agreedAt((context.now ?? Date.now)());
  restWrite(context.root, 'POST', issuePath(number, '/comments'), { body: recordText({ version, by: 'chat', at, plan: snapshot.plan.hash, tasks: snapshot.tasks }) });
  return { ok: true, plan: number, version, tasks: snapshot.tasks.length, ...(toldBefore ?? (await tellWhole(context.service, notices))) };
}

async function propose(context, number, file) {
  const plan = snapshotOf(context.root, number);
  const unfit = plan.reason ?? tooManyTasks(plan) ?? outsideReason(number, plan.plan.text);
  if (unfit) return refusal(unfit);
  const snapshot = withSecurityPaths(context.root, plan);
  if (snapshot.reason) return refusal(snapshot.reason);
  const russian = russianForCard(snapshot, file);
  return russian.reason ? { ok: false, ...russian } : proposePlan(context, russian, proposalNotices(russian));
}

/** `{words, file}`: `args` without the `option` and its file, null when it is not given, or null when the option has no value or comes twice. */
function splitFile(args, option) {
  const at = args.indexOf(option);
  if (at === -1) return { words: args, file: null };
  const file = args[at + 1] ?? '';
  const words = args.toSpliced(at, 2);
  return file.trim() === '' || file.startsWith('--') || words.includes(option) ? null : { words, file };
}

/** `{flag, number, russian, judged}`, the way of the step, its issue and its two files, null for one not given, or null when `args` are no usage of the step. */
function parsed(args) {
  const russian = splitFile(args, RU_FILE);
  const judged = russian && splitFile(russian.words, JUDGED);
  if (!judged || judged.words.length !== 2) return null;
  const { words } = judged;
  const isTask = words[0] === '--task';
  const [number, flag] = isTask ? words.toReversed() : words;
  const taken = isTask ? [] : Object.hasOwn(FILES, flag) && FILES[flag];
  const given = [...(russian.file === null ? [] : [RU_FILE]), ...(judged.file === null ? [] : [JUDGED])];
  return NUMBER.test(number) && taken && given.every((option) => taken.includes(option)) ? { flag, number: Number(number), russian: russian.file, judged: judged.file } : null;
}

export async function planStep(context, args) {
  try {
    const given = parsed(args);
    if (!given) return refusal(USAGE);
    const { flag, number, russian } = given;
    if (flag === '--task') return taskInPlan(context.root, number);
    if (flag === '--refined') return await refine(context, number, given);
    return flag === '--propose' ? await propose(context, number, russian) : await agreedInChat(context, number, russian);
  } catch (error) {
    return refusal(reasonOf(error));
  }
}
