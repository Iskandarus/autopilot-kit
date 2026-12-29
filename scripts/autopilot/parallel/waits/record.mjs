// Writes what a task waits for into its issue body for the step `depend`: a `Blocked by:` or `Blocked until:` line under Dependencies, every other byte kept; a held issue is not written.

import { config } from '../../config/active.mjs';
import { issuePath, restRead, restWrite } from '../../gh-rest/rest.mjs';
import { reasonOf } from '../../issues/args.mjs';
import { authorJudge, authorOf, RELEASE_LABEL } from '../../issues/authors.mjs';
import { holdOf } from '../../issues/release.mjs';
import { linesOf } from '../../owner/plan/sections.mjs';
import { localTime } from '../graphql-limit/local-time.mjs';
import { setDependency } from '../issues.mjs';
import { addressOf, inDoneWhen, momentOf, nameOf, segmentsOf, utcOf, waitsOf, withPast } from './lines.mjs';
import { mayPass, readState } from './state.mjs';

const refusal = (reason, retry = false) => ({ ok: false, ...(retry ? { retry } : {}), reason: `${reason}, so nothing was written.` });

/** The issue as REST answers it, or null for an answer that is no issue in JSON; throws when the call fails. */
function ownIssue(root, number) {
  try {
    const issue = restRead(root, issuePath(number));
    return Array.isArray(issue?.labels) ? issue : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

/** The body of the issue that may be written, or the `refused` answer. */
function writable(root, number) {
  const issue = ownIssue(root, number);
  if (!issue) return { refused: refusal(`GitHub answered no readable JSON for issue ${number}`, true) };
  if (issue.pull_request) return { refused: refusal(`${number} is a pull request and not an issue`) };
  const judge = authorJudge(root);
  const hold = holdOf(root, judge, number, { ...authorOf(issue), labels: issue.labels.map(({ name }) => name) });
  if (!hold.held) return { body: issue.body ?? '' };
  const warning = [judge.warning(), hold.warning].filter(Boolean).join(' ');
  const why = warning || `Its author is not trusted and it is not released by the label ${RELEASE_LABEL}, or it was changed after that`;
  return { refused: refusal(`Issue ${number} is held. ${why.replace(/\.$/, '')}`, Boolean(judge.warning() || hold.unread)) };
}

const endOf = (segment) => /\r?\n$/.exec(segment)?.[0] ?? '';

function appended(body, line, eol) {
  const trailing = body.endsWith('\n');
  const gap = body === '' || /\n\r?\n$/.test(body) ? '' : trailing ? eol : eol + eol;
  return `${body}${gap}## Dependencies${eol}${eol}${line}${trailing ? eol : ''}`;
}

function withLine(body, line) {
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = linesOf(body);
  const start = lines.findIndex(({ level, title }) => level === 2 && title === 'Dependencies');
  if (start === -1) return appended(body, line, eol);
  const next = lines.findIndex(({ level }, at) => at > start && level !== undefined && level <= 2);
  let last = (next === -1 ? lines.length : next) - 1;
  while (last > start && lines[last].line.trim() === '') last -= 1;
  const segments = segmentsOf(body);
  const head = segments.slice(0, last + 1).join('');
  const added = endOf(segments[last]) ? `${line}${eol}` : `${eol}${line}`;
  return `${head}${added}${body.slice(head.length)}`;
}

function write(root, number, body) {
  restWrite(root, 'PATCH', issuePath(number), { body });
}

/** Adds the line, or refuses when it would not count where it lands. */
function add(root, number, body, line) {
  const next = withLine(body, line);
  if (waitsOf(next).length === waitsOf(body).length) return refusal(`A line added to issue ${number} would stand in a fenced block that is not closed`);
  write(root, number, next);
  return null;
}

/** Leaves the body one `Blocked until:` line, the new one in the place of the first. */
function replace(root, number, body, [first, ...others], line) {
  if ([first, ...others].some(({ at }) => inDoneWhen(body, at))) return refusal(`Issue ${number} has a Blocked until line inside Done when, which depend does not change`);
  const removed = new Set(others.map(({ at }) => at));
  const segments = segmentsOf(body);
  segments[first.at] = `${first.mark}${line}${endOf(segments[first.at])}`;
  write(root, number, segments.filter((segment, at) => !removed.has(at)).join(''));
  return null;
}

function answered(act) {
  try {
    return act();
  } catch (error) {
    const passing = mayPass({ ok: false, timedOut: false, stdout: '', stderr: error.message });
    return { ok: false, ...(passing ? { retry: true } : {}), reason: reasonOf(error) };
  }
}

const sameIssue = (left, right) => left.number === right.number && `${left.owner}/${left.repo}`.toLowerCase() === `${right.owner}/${right.repo}`.toLowerCase();

function waitFor({ root }, number, ref) {
  const own = writable(root, number);
  if (own.refused) return own.refused;
  const read = readState(root, { kind: 'by', issue: ref });
  if (read.why) return refusal(`${ref.link} could not be read as a GitHub issue: ${read.why}`, read.retry);
  const already = waitsOf(own.body).some(({ kind, issue }) => kind === 'by' && issue !== null && sameIssue(issue, ref));
  const failed = already ? null : add(root, number, own.body, `Blocked by: ${ref.link}`);
  return failed ?? { ok: true, issue: Number(number), blockedBy: ref.link, state: read.state, already };
}

/** `depend N <address>`: a GitHub dependency for an issue of this repository, else the line `Blocked by: <link>`. */
export function recordWait(context, number, address) {
  const ref = addressOf(address);
  if (!ref) return refusal(`${address.slice(0, 200)} is not the address of a GitHub issue, https://github.com/<owner>/<repo>/issues/<n>`);
  if (`${ref.owner}/${ref.repo}`.toLowerCase() !== config().repository.toLowerCase()) return answered(() => waitFor(context, number, ref));
  if (ref.number === Number(number)) return refusal(`Issue ${number} cannot wait for itself`);
  return setDependency(context.root, number, String(ref.number));
}

function waitUntil(root, number, time) {
  const own = writable(root, number);
  if (own.refused) return own.refused;
  const until = utcOf(time);
  const line = `Blocked until: ${until}`;
  const found = waitsOf(own.body).filter(({ kind }) => kind === 'until');
  const already = found.length === 1 && found[0].time === Date.parse(until);
  let failed = null;
  if (!already) failed = found.length === 0 ? add(root, number, own.body, line) : replace(root, number, own.body, found, line);
  return failed ?? { ok: true, issue: Number(number), until, local: localTime(new Date(time)), already };
}

/** `depend N --until <moment>`: the one line `Blocked until: <UTC>` of the issue. */
export function recordUntil(context, number, text) {
  const moment = momentOf(text.trim());
  if (!moment) return refusal(`"${text.slice(0, 80)}" cannot be read as a date and time, such as 2026-12-31 09:00 or 2026-12-31T07:00:00Z`);
  if (moment.time <= (context.clock?.now() ?? Date.now())) return refusal(`${localTime(new Date(moment.time))} has passed`);
  return answered(() => waitUntil(context.root, number, moment.time));
}

function usedToPast(root, number, names) {
  const own = writable(root, number);
  if (own.refused) return own.refused;
  const used = waitsOf(own.body).filter((wait) => names.includes(nameOf(wait)));
  const free = used.filter(({ at }) => !inDoneWhen(own.body, at));
  if (free.length > 0) write(root, number, withPast(own.body, free));
  return free.length === used.length ? { ok: true } : { ok: false, reason: `Issue ${number} has such a line inside Done when, which is left as it is.` };
}

/** Begins the lines of the waits called `names` with `Was blocked`, in the body as it is now and only while it is not held: `{ok, reason}`. */
export const markPast = (root, number, names) => answered(() => usedToPast(root, number, names));
