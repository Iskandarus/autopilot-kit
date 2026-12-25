// The agreement record: one fixed comment on the parent of a feature plan, and the records of a parent that count, each an unedited comment of the signed-in account in exactly that form.

import { issuePath, restPages, restRead } from '../../gh-rest/rest.mjs';
import { localTime } from '../../parallel/graphql-limit/local-time.mjs';
import { isOwnerPathEntry } from './sections.mjs';

export const AGREED_BY = { chat: 'the owner in the chat', bot: 'the owner in the bot' };

const VERSION = /^Plan agreed: version ([1-9]\d{0,8})$/;
const BY_BOT = /^the owner in the bot, version ([1-9]\d{0,8}) of the service$/;
const BY = /^By: (.+)$/;
const AT = /^At: (\d{4}-\d{2}-\d{2} \d{2}:\d{2} \(\d{2}:\d{2} UTC\))$/;
const PLAN = /^Plan: ([0-9a-f]{64})$/;
const TASK = /^Task: ([1-9]\d{0,8}) ([a-z][a-z0-9-]*)\/([a-z0-9]+(?:-[a-z0-9]+)*) ([0-9a-f]{64})(?: (.+))?$/;
const BETWEEN_PATHS = ', ';

/** The time of an agreement as the record words it: the machine's local time with the UTC time in brackets. */
export const agreedAt = (ms) => `${localTime(new Date(ms))} (${new Date(ms).toISOString().slice(11, 16)} UTC)`;

const byWords = (by, serviceVersion) => (by === 'bot' ? `${AGREED_BY.bot}, version ${serviceVersion} of the service` : AGREED_BY[by]);

const taskWords = ({ number, role, slug, hash, ownerPaths = [] }) => `${number} ${role}/${slug} ${hash}${ownerPaths.length > 0 ? ` ${ownerPaths.join(BETWEEN_PATHS)}` : ''}`;

/** The text of a record of `{version, by, serviceVersion, at, plan, tasks: [{number, role, slug, hash, ownerPaths}]}`, the tasks by number; `serviceVersion` only for `by: 'bot'`, `ownerPaths` only for a task that has some. */
export function recordText({ version, by, serviceVersion, at, plan, tasks }) {
  const lines = [`Plan agreed: version ${version}`, `By: ${byWords(by, serviceVersion)}`, `At: ${at}`, `Plan: ${plan}`];
  const sorted = [...tasks].sort((a, b) => a.number - b.number);
  return [...lines, ...sorted.map((task) => `Task: ${taskWords(task)}`)].join('\n');
}

function byOf(words) {
  if (words === AGREED_BY.chat) return { by: 'chat' };
  const bot = BY_BOT.exec(words);
  return bot ? { by: 'bot', serviceVersion: Number(bot[1]) } : null;
}

function taskOf(line) {
  const found = TASK.exec(line);
  if (!found) return null;
  const ownerPaths = found[5]?.split(BETWEEN_PATHS);
  if (ownerPaths && !ownerPaths.every(isOwnerPathEntry)) return null;
  return { number: Number(found[1]), role: found[2], slug: found[3], hash: found[4], ...(ownerPaths ? { ownerPaths } : {}) };
}

/** The record a comment body holds, or null when the body is not exactly the fixed form. */
export function parseRecord(body) {
  if (typeof body !== 'string') return null;
  const [version, by, at, plan, ...rest] = body.split('\n');
  const found = [VERSION.exec(version ?? ''), BY.exec(by ?? ''), AT.exec(at ?? ''), PLAN.exec(plan ?? '')];
  if (found.some((match) => !match) || rest.length === 0) return null;
  const tasks = rest.map(taskOf);
  if (tasks.some((task) => !task) || new Set(tasks.map((task) => task.number)).size !== tasks.length) return null;
  const agreedBy = byOf(found[1][1]);
  if (!agreedBy) return null;
  const record = { version: Number(found[0][1]), ...agreedBy, at: found[2][1], plan: found[3][1], tasks };
  return recordText(record) === body ? record : null;
}

const edited = (comment) => !(Date.parse(comment.updated_at) <= Date.parse(comment.created_at));

/** The login of the account gh is signed in with; throws when it cannot be read, as no record can be trusted then. */
export function signedInLogin(root) {
  const login = restRead(root, 'user')?.login;
  if (typeof login !== 'string' || login === '') throw new Error('The signed-in account cannot be read, so no agreement can be trusted.');
  return login;
}

/** The records that count on issue `number`, oldest first. */
export function agreementsOf(root, number) {
  const login = signedInLogin(root);
  return restPages(root, issuePath(number, '/comments'))
    .filter((comment) => comment.user?.login === login && !edited(comment))
    .map((comment) => parseRecord(comment.body))
    .filter(Boolean);
}

/** True when `record` agrees exactly the plan hash and tasks of `snapshot`. */
export function agreesWith(record, snapshot) {
  const agreed = record.tasks.map(taskWords).sort().join('\n');
  return record.plan === snapshot.plan.hash && agreed === snapshot.tasks.map(taskWords).sort().join('\n');
}
