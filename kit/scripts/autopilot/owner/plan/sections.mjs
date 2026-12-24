// The parts of a feature plan in issue bodies: the Plan section of the parent with its four sub-headings, and each task's Role and Slug lines and Done when section, each hashed for the agreement record.

import { createHash } from 'node:crypto';

export const PLAN_PARTS = ['Implementation', 'Limits', 'Decisions', 'Trade-offs'];

const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t]*$/;
const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})/;
const ROLE = /^[a-z][a-z0-9-]*$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const unixLines = (text) => (text ?? '').replace(/\r\n/g, '\n');

/** The text a hash is taken of: ticked boxes read as empty, LF line ends, no trailing spaces, the ends trimmed. */
export const normalized = (text) => unixLines(text).replace(/- \[[xX]\]/g, '- [ ]').replace(/[ \t]+$/gm, '').trim();

export const hashOf = (text) => createHash('sha256').update(normalized(text)).digest('hex');

/** The lines of `text`, each with its heading `{level, title}` when it is one, and `fenced` when it belongs to a fenced block. */
export function linesOf(text) {
  let fence = null;
  return unixLines(text).split('\n').map((line) => {
    const opening = FENCE.exec(line);
    if (opening && (fence === null || opening[1].startsWith(fence))) {
      fence = fence === null ? opening[1][0].repeat(opening[1].length) : null;
      return { line, fenced: true };
    }
    if (fence !== null) return { line, fenced: true };
    const heading = HEADING.exec(line);
    return heading ? { line, level: heading[1].length, title: heading[2] } : { line };
  });
}

/** The texts under every heading of `level` titled `title`, each up to the next heading of that level or higher. */
function sectionsOf(text, level, title) {
  const lines = linesOf(text);
  const found = [];
  lines.forEach((entry, at) => {
    if (entry.level !== level || entry.title !== title) return;
    const end = lines.findIndex((next, after) => after > at && next.level !== undefined && next.level <= level);
    found.push(lines.slice(at + 1, end === -1 ? undefined : end).map((next) => next.line).join('\n'));
  });
  return found;
}

function lineValue(text, name) {
  const line = linesOf(text).find((entry) => !entry.fenced && entry.level === undefined && entry.line.startsWith(`${name}:`));
  return line ? line.line.slice(name.length + 1).trim() : null;
}

/** `{text, hash}` of the parent's Plan section, or the `reason` it is not a complete plan. */
export function planOf(number, body) {
  const sections = sectionsOf(body, 2, 'Plan');
  if (sections.length === 0) return { reason: `Issue ${number} has no Plan section` };
  if (sections.length > 1) return { reason: `Issue ${number} has more than one Plan section` };
  for (const part of PLAN_PARTS) {
    const under = sectionsOf(sections[0], 3, part);
    if (under.length === 0) return { reason: `The plan of issue ${number} has no ${part}` };
    if (under.every((text) => normalized(text) === '')) return { reason: `The plan of issue ${number} has nothing under ${part}` };
  }
  return { text: unixLines(sections[0]).trim(), hash: hashOf(sections[0]) };
}

/** The reason the Plan section `text` of `number` holds text outside its four parts, each part named once, or null. */
export function outsideReason(number, text) {
  const lines = linesOf(text);
  const first = lines.findIndex(({ level }) => level === 3);
  const titles = lines.filter(({ level }) => level === 3).map(({ title }) => title);
  const outside = [
    ...(lines.slice(0, first).some(({ line }) => line.trim() !== '') ? ['text before the first ### heading'] : []),
    ...new Set(titles.filter((title) => !PLAN_PARTS.includes(title)).map((title) => `### ${title.slice(0, 60)}`)),
    ...PLAN_PARTS.filter((part) => titles.indexOf(part) !== titles.lastIndexOf(part)).map((part) => `### ${part} more than once`),
  ];
  if (outside.length === 0) return null;
  return `The plan of issue ${number} has text outside its four parts, so nothing was sent: ${outside.join(', ')}. Move it into a part, as the bot shows the owner only one text for each of ${PLAN_PARTS.join(', ')}.`;
}

function wordLine(number, body, name, form, noun) {
  const value = lineValue(body, name);
  if (value === null) return { reason: `Issue ${number} has no ${name} line` };
  return form.test(value) ? { value } : { reason: `Issue ${number} has a ${name} line that is not ${noun}: "${value.slice(0, 60)}"` };
}

/** `{role, slug}` of a task's Role and Slug lines, or the `reason` one is missing or malformed. */
export function namesOf(number, body) {
  const role = wordLine(number, body, 'Role', ROLE, 'a role name');
  if (role.reason) return role;
  const slug = wordLine(number, body, 'Slug', SLUG, 'a slug of lowercase words joined by hyphens');
  return slug.reason ? slug : { role: role.value, slug: slug.value };
}

/** `{text, hash}` of a task's one Done when section, or the `reason` it has none, several or an empty one. */
export function criteriaOf(number, body) {
  const sections = sectionsOf(body, 2, 'Done when');
  if (sections.length === 0) return { reason: `Issue ${number} has no Done when section` };
  if (sections.length > 1) return { reason: `Issue ${number} has more than one Done when section` };
  if (normalized(sections[0]) === '') return { reason: `Issue ${number} has an empty Done when section` };
  return { text: unixLines(sections[0]).trim(), hash: hashOf(sections[0]) };
}

/** `{role, slug, hash, doneWhen}` of a task, the hash and the text those of its Done when section, or the `reason` it cannot be a task of a plan. */
export function taskOf(number, body) {
  const names = namesOf(number, body);
  if (names.reason) return names;
  const criteria = criteriaOf(number, body);
  return criteria.reason ? criteria : { ...names, hash: criteria.hash, doneWhen: criteria.text };
}
