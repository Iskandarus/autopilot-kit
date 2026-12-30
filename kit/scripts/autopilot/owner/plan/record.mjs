// The agreement record: one fixed comment on the parent of a feature plan, and the records of a parent that count, each an unedited comment of the signed-in account in exactly that form.

import { issuePath, restPages, restRead } from '../../gh-rest/rest.mjs';
import { localTime } from '../../parallel/graphql-limit/local-time.mjs';
import { isOwnerPathEntry } from './sections.mjs';

export const AGREED_BY = { chat: 'the owner in the chat', bot: 'the owner in the bot' };

const VERSION = /^Plan agreed: version ([1-9]\d{0,8})$/;
const BY_BOT = /^the owner in the bot, version ([1-9]\d{0,8}) of the service$/;
const BY = /^By: (.+)$/;
export const AT_LINE = /^At: (\d{4}-\d{2}-\d{2} \d{2}:\d{2} \(\d{2}:\d{2} UTC\))$/;
export const PLAN_LINE = /^Plan: ([0-9a-f]{64})$/;
const TASK = /^Task: ([1-9]\d{0,8}) ([a-z][a-z0-9-]*)\/([a-z0-9]+(?:-[a-z0-9]+)*) ([0-9a-f]{64})(?: (.+))?$/;
const SECURITY_PATHS = /^Security paths: (.+)$/;
export const BETWEEN_PATHS = ', ';

/** The time of an agreement as the record words it: the machine's local time with the UTC time in brackets. */
export const agreedAt = (ms) => `${localTime(new Date(ms))} (${new Date(ms).toISOString().slice(11, 16)} UTC)`;

const byWords = (by, serviceVersion) => (by === 'bot' ? `${AGREED_BY.bot}, version ${serviceVersion} of the service` : AGREED_BY[by]);

/** The owner paths of a task as a line of a record ends with them; nothing for a task without any. */
export const pathsEnding = ({ ownerPaths = [] }) => (ownerPaths.length > 0 ? ` ${ownerPaths.join(BETWEEN_PATHS)}` : '');

const taskWords = (task) => `${task.number} ${task.role}/${task.slug} ${task.hash}${pathsEnding(task)}`;

const byNumber = (tasks) => [...tasks].sort((a, b) => a.number - b.number);

/** The line of the owner paths the owner was shown as security paths, each once in the order of the tasks; none without any. */
function securityLines(tasks) {
  const shown = [...new Set(byNumber(tasks).flatMap(({ securityPaths = [] }) => securityPaths))];
  return shown.length > 0 ? [`Security paths: ${shown.join(BETWEEN_PATHS)}`] : [];
}

const agreedLines = (tasks) => [...byNumber(tasks).map((task) => `Task: ${taskWords(task)}`), ...securityLines(tasks)];

/** The text of a record of `{version, by, serviceVersion, at, plan, tasks: [{number, role, slug, hash, ownerPaths, securityPaths}]}`, the tasks by number; `serviceVersion` only for `by: 'bot'`, `ownerPaths` only for a task that has some, `securityPaths` those of them the owner was shown as security paths. */
export function recordText({ version, by, serviceVersion, at, plan, tasks }) {
  return [`Plan agreed: version ${version}`, `By: ${byWords(by, serviceVersion)}`, `At: ${at}`, `Plan: ${plan}`, ...agreedLines(tasks)].join('\n');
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

/** The tasks of the lines after the plan hash, each with the `securityPaths` among its owner paths that the last line names when it is there; null when a line is no task or a task comes twice. */
function tasksOf(lines) {
  const shown = SECURITY_PATHS.exec(lines.at(-1) ?? '')?.[1].split(BETWEEN_PATHS);
  const tasks = (shown ? lines.slice(0, -1) : lines).map(taskOf);
  if (tasks.length === 0 || tasks.some((task) => !task) || new Set(tasks.map((task) => task.number)).size !== tasks.length) return null;
  return tasks.map((task) => {
    const securityPaths = (task.ownerPaths ?? []).filter((entry) => shown?.includes(entry));
    return securityPaths.length > 0 ? { ...task, securityPaths } : task;
  });
}

/** The record a comment body holds, or null when the body is not exactly the fixed form. */
export function parseRecord(body) {
  if (typeof body !== 'string') return null;
  const [version, by, at, plan, ...rest] = body.split('\n');
  const found = [VERSION.exec(version ?? ''), BY.exec(by ?? ''), AT_LINE.exec(at ?? ''), PLAN_LINE.exec(plan ?? '')];
  if (found.some((match) => !match)) return null;
  const tasks = tasksOf(rest);
  const agreedBy = byOf(found[1][1]);
  if (!tasks || !agreedBy) return null;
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

/** The bodies of the comments on issue `number` a record may be read from, oldest first: unedited ones of the signed-in account, its `login` read when not given. */
export function recordBodies(root, number, login = signedInLogin(root)) {
  return restPages(root, issuePath(number, '/comments'))
    .filter((comment) => comment.user?.login === login && !edited(comment))
    .map((comment) => comment.body);
}

/** The records that count on issue `number`, oldest first. */
export const agreementsOf = (root, number) => recordBodies(root, number).map(parseRecord).filter(Boolean);

/** True when `record` agrees exactly the plan hash and tasks of `snapshot`, with the same paths shown as security paths. */
export const agreesWith = (record, snapshot) => record.plan === snapshot.plan.hash && agreedLines(record.tasks).join('\n') === agreedLines(snapshot.tasks).join('\n');
