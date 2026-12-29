// The Russian text of a plan for the bot: the file of `--ru-file <file>` checked against the plan as it reads on GitHub, and the notices' and the card's texts made of it; the limits of the card hold only for the text of a card.

import { readFileSync } from 'node:fs';
import { text } from '../../service/texts.mjs';
import { CARD_REFUSED } from './card.mjs';
import { PLAN_PARTS } from './sections.mjs';

const PARENT_TITLE_LIMIT = 256;
const TITLE_LIMIT = 100;
const DONE_WHEN_LIMIT = 3000;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const LINE_BREAKS = /[\n-\r\x1c-\x1e\x85\u2028\u2029]+/g;
export const PART_KEYS = { Implementation: 'planPartImplementation', Limits: 'planPartLimits', Decisions: 'planPartDecisions', 'Trade-offs': 'planPartTradeOffs' };

export const entryOf = (value) => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {});

export const isFilled = (value) => typeof value === 'string' && value.trim() !== '';

const isGiven = (value) => value !== undefined && value !== null;

export const isRussian = (value) => typeof value === 'string' && CYRILLIC.test(value);

export const lengthOf = (value) => [...value].length;

export const oneLine = (value) => value.trim().replace(LINE_BREAKS, ' ');

export const byNumber = (tasks) => [...tasks].sort((a, b) => a.number - b.number);

/** `{given}`, the JSON object in the `file` of `option`, or the `reason` it cannot be read. */
export function readGiven(file, option) {
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch (error) {
    return { reason: `The file ${file} of ${option} is not readable: ${error.code ?? error.message}.` };
  }
  try {
    return { given: entryOf(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))) };
  } catch {
    return { reason: `The file ${file} of ${option} is not JSON, so nothing was sent.` };
  }
}

/** The paths `given` leaves out of what the plan of `tasks` needs, in the order of the file. */
function gapsOf({ tasks }, given) {
  const plan = entryOf(given.plan);
  const fields = [
    ['title', isRussian(given.title)],
    ['plan.hash', isFilled(plan.hash)],
    ...PLAN_PARTS.map((part) => [`plan.${part}`, isRussian(plan[part])]),
    ...byNumber(tasks).flatMap(({ number, ownerPaths }) => {
      const task = entryOf(entryOf(given.tasks)[number]);
      return [
        [`tasks.${number}.hash`, isFilled(task.hash)],
        [`tasks.${number}.title`, isRussian(task.title)],
        [`tasks.${number}.doneWhen`, isRussian(task.doneWhen)],
        ...(ownerPaths ? [[`tasks.${number}.ownerPaths`, isGiven(task.ownerPaths)]] : []),
      ];
    }),
  ];
  return fields.filter(([, present]) => !present).map(([path]) => path);
}

function extraClause(number, group, keys, noun) {
  if (keys.length === 0) return [];
  return [`${keys.map((key) => `${group}.${key}`).join(', ')}, which ${keys.length === 1 ? `is not a ${noun}` : `are not ${noun}s`} of plan ${number}`];
}

function extraReason({ number, tasks }, given) {
  const extra = [
    ...extraClause(number, 'plan', Object.keys(given.plan).filter((key) => key !== 'hash' && !PLAN_PARTS.includes(key)), 'part'),
    ...extraClause(number, 'tasks', Object.keys(given.tasks).filter((key) => !tasks.some((task) => String(task.number) === key)), 'task'),
  ];
  return extra.length === 0 ? null : `The Russian text holds ${extra.join(', and ')}, so nothing was sent.`;
}

const sameList = (given, wanted) => (Array.isArray(given) && wanted !== undefined ? JSON.stringify(given) === JSON.stringify(wanted) : given === wanted);

function staleReason({ plan, tasks }, given) {
  const changed = byNumber(tasks).flatMap(({ number, hash, ownerPaths }) => {
    const task = given.tasks[number];
    return [...(task.hash.trim() === hash ? [] : [`tasks.${number}`]), ...(sameList(task.ownerPaths, ownerPaths) ? [] : [`tasks.${number}.ownerPaths`])];
  });
  const stale = [...(given.plan.hash.trim() === plan.hash ? [] : ['plan']), ...changed];
  if (stale.length === 0) return null;
  return `The Russian text was made for another version of ${stale.join(', ')}, so nothing was sent: translate the changed text again and take its hash from source.`;
}

/** The reason the Russian title of a plan does not fit a notice, or null. */
export function longTitleReason({ number, title }) {
  return lengthOf(title) > PARENT_TITLE_LIMIT ? `The Russian title of plan ${number} has ${lengthOf(title)} characters, and a notice takes ${PARENT_TITLE_LIMIT}, so nothing was sent.` : null;
}

function cardReason({ tasks }) {
  for (const [index, { number, title, doneWhen, securityPaths }] of tasks.entries()) {
    if (lengthOf(title) > TITLE_LIMIT) return `${CARD_REFUSED}tasks[${index}].title: the Russian title of ${number}${securityPaths ? ' with the mark of its security paths' : ''} has ${lengthOf(title)} characters, and a card shows ${TITLE_LIMIT}.`;
    if (lengthOf(doneWhen) > DONE_WHEN_LIMIT) return `${CARD_REFUSED}tasks[${index}].doneWhen: the title and Done when of ${number} in Russian have ${lengthOf(doneWhen)} characters, and a card takes 1 to ${DONE_WHEN_LIMIT}.`;
  }
  return null;
}

const shownEntry = (path, written) => text(path.endsWith('/') ? 'planOwnerFolder' : 'planOwnerFile', { path: written(path) });

const pathsLine = (key, entries, written) => (entries.length > 0 ? [text(key, { paths: entries.map((entry) => shownEntry(entry, written)).join(', ') })] : []);

const otherPathsOf = ({ ownerPaths = [], securityPaths = [] }) => ownerPaths.filter((entry) => !securityPaths.includes(entry));

/** The lines that name the security paths and the other owner paths of a task the session merges without the owner's press, each path as `written` gives it; none for a task without them. */
export const pathLines = (task, written = (path) => path) => [
  ...pathsLine('planTaskSecurityPaths', task.securityPaths ?? [], written),
  ...pathsLine('planTaskOwnerPaths', otherPathsOf(task), written),
];

const markedLine = (key, tasks) => (tasks.length > 0 ? [text(key, { tasks: tasks.map(({ number }) => number).join(', ') })] : []);

/** The line that names the tasks with security paths and the one that names those with other owner paths, each in a list that is empty when no task has any. */
export const markedLines = ({ tasks }) => ({
  security: markedLine('planPageSecurity', tasks.filter(({ securityPaths = [] }) => securityPaths.length > 0)),
  owner: markedLine('planPageOwner', tasks.filter((task) => otherPathsOf(task).length > 0)),
});

/** The Russian title of a task in one line, after the mark of a task that changes security paths. */
export const shownTitle = ({ securityPaths }, title) => (securityPaths ? `${text('planTaskSecurityTitle')} ${oneLine(title)}` : oneLine(title));

function translated(snapshot, given) {
  const tasks = snapshot.tasks.map((task) => {
    const title = shownTitle(task, given.tasks[task.number].title);
    return { ...task, title, doneWhen: [title, ...pathLines(task), given.tasks[task.number].doneWhen.trim()].join('\n') };
  });
  const parts = PLAN_PARTS.map((part) => `${text(PART_KEYS[part])}\n\n${given.plan[part].trim()}`);
  const listed = tasks.map(({ number, role, slug, doneWhen }) => `#${number} ${role}/${slug}: ${doneWhen}`);
  return { ...snapshot, title: oneLine(given.title), plan: { ...snapshot.plan, text: [...parts, ...listed].join('\n\n') }, tasks, given };
}

function checked(snapshot, file) {
  if (file === null) return { reason: `Plan ${snapshot.number} goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: ${gapsOf(snapshot, {}).join(', ')}.` };
  const { reason: unread, given } = readGiven(file, '--ru-file');
  if (unread) return { reason: unread };
  const gaps = gapsOf(snapshot, given);
  if (gaps.length > 0) return { reason: `The Russian text of plan ${snapshot.number} is not complete, so nothing was sent. Missing: ${gaps.join(', ')}.` };
  const unfit = extraReason(snapshot, given) ?? staleReason(snapshot, given);
  if (unfit) return { reason: unfit };
  const russian = translated(snapshot, given);
  const reason = longTitleReason(russian);
  return reason ? { reason } : russian;
}

/** The hashes of the English texts of a plan and the owner paths of its tasks, as a refusal over a file names them. */
export function sourceOf({ plan, tasks }) {
  const withPaths = tasks.filter(({ ownerPaths }) => ownerPaths);
  return {
    plan: plan.hash,
    tasks: Object.fromEntries(tasks.map(({ number, hash }) => [number, hash])),
    ...(withPaths.length > 0 ? { ownerPaths: Object.fromEntries(withPaths.map(({ number, ownerPaths }) => [number, ownerPaths])) } : {}),
  };
}

/** `snapshot` with the texts of the Russian `file` for the bot, the hashes of the English ones and the file as `given`, or `{reason, source}` when the file does not fit it; a null `file` was not given. */
export function russianOf(snapshot, file) {
  const russian = checked(snapshot, file);
  return russian.reason ? { reason: russian.reason, source: sourceOf(snapshot) } : russian;
}

/** The answer of `russianOf`, refused as well over a text past the limits of a card. */
export function russianForCard(snapshot, file) {
  const russian = russianOf(snapshot, file);
  const reason = russian.reason ? null : cardReason(russian);
  return reason ? { reason, source: sourceOf(snapshot) } : russian;
}
