// The lines of an issue body that say what its task waits for besides its GitHub dependencies, `Blocked by: <address>` and `Blocked until: <moment>`, in the first column, with or without a list mark, outside a fenced block; and the addresses and moments they name.

import { linesOf } from '../../owner/plan/sections.mjs';

const WAIT = /^([-*] )?Blocked (by|until):(.*)$/;
const ADDRESS = /^https?:\/\//i;
const ISSUE = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9]\d*)\/?(?:[?#]\S*)?$/i;
const MOMENT = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?)?(Z|[+-]\d\d:?\d\d)?$/i;
const PAST = /^(?:[-*] )?Was blocked (?:by|until):/;
const MINUTE_MS = 60_000;
const NAME_SHOWN = 300;

/** True when the text is written as a web address, of a GitHub issue or not. */
export const isAddress = (text) => ADDRESS.test(text ?? '');

/** `{owner, repo, number, link}` of the address of a GitHub issue, or null for any other text. */
export function addressOf(text) {
  const [, owner, repo, number] = ISSUE.exec(text) ?? [];
  if (!owner || repo === '.' || repo === '..') return null;
  return { owner, repo, number: Number(number), link: `https://github.com/${owner}/${repo}/issues/${number}` };
}

function offsetOf(zone) {
  if (zone.toUpperCase() === 'Z') return 0;
  const [hours, minutes] = [Number(zone.slice(1, 3)), Number(zone.slice(-2))];
  if (hours > 23 || minutes > 59) return null;
  return (zone.startsWith('-') ? -1 : 1) * (hours * 60 + minutes) * MINUTE_MS;
}

/** `{time, zoned}` of a date with or without a time of day and a zone, one with no zone read as local time of this machine, or null when it cannot be read. */
export function momentOf(text) {
  const found = MOMENT.exec(text);
  if (!found) return null;
  const [, year, month, day, hour = '00', minute = '00', second = '00', zone] = found;
  const parts = [Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second)];
  const utc = new Date(Date.UTC(...parts));
  if (utc.toISOString().slice(0, 19) !== `${year}-${month}-${day}T${hour}:${minute}:${second}`) return null;
  if (!zone) return { time: new Date(...parts).getTime(), zoned: false };
  const offset = offsetOf(zone);
  return offset === null ? null : { time: utc.getTime() - offset, zoned: true };
}

/** The UTC form of a time as a line holds it. */
export const utcOf = (time) => new Date(time).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** What a wait names: the link of its issue or its moment in UTC, else its text as written. */
export function nameOf({ kind, value, issue, time }) {
  if (kind === 'by') return issue ? issue.link : value.slice(0, NAME_SHOWN);
  return time === null ? value.slice(0, NAME_SHOWN) : utcOf(time);
}

function waitOf(kind, value) {
  if (kind === 'by') return isAddress(value) ? { kind, value, issue: addressOf(value) } : null;
  const moment = momentOf(value);
  return { kind, value, time: moment?.zoned ? moment.time : null };
}

/** The waits of the body in its order, each `{kind, value, at, mark}` with `at` the index of its line: `by` with `issue`, null for an address of no GitHub issue, and `until` with `time`, null for a moment that cannot be read or has no zone. */
export function waitsOf(body) {
  return linesOf(body).flatMap(({ line, fenced }, at) => {
    const [, mark = '', kind, rest] = (fenced ? null : WAIT.exec(line)) ?? [];
    const wait = kind ? waitOf(kind, rest.trim()) : null;
    return wait ? [{ ...wait, at, mark }] : [];
  });
}

/** The lines of a body with their line ends. */
export const segmentsOf = (body) => body.split(/(?<=\n)/);

/** Whether line `at` of the body stands in the section Done when. */
export function inDoneWhen(body, at) {
  const heading = linesOf(body).slice(0, at).findLast(({ level }) => level !== undefined && level <= 2);
  return heading?.level === 2 && heading.title === 'Done when';
}

/** The body with the line of every wait in `used` begun with `Was blocked`, all else kept. */
export function withPast(body, used) {
  const segments = segmentsOf(body);
  for (const { at, mark } of used) segments[at] = `${mark}Was b${segments[at].slice(mark.length + 1)}`;
  return segments.join('');
}

/** How many lines of the body say what its task waited for before. */
export const pastCount = (body) => linesOf(body).filter(({ line, fenced }) => !fenced && PAST.test(line)).length;
