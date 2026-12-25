// The files a task names, as its action reads them: a file at the root of the project counts as any other, a folder without its last slash and a glob for all they may hold.

import { namedSegments } from '../../../config/patterns.mjs';
import { spansOf } from '../conflicts.mjs';

const ROOT_FILE = /^[\w.-]*\.\w+$/;
const ROOT_GLOB = /^(?=.*\*|.*\{[^}]*,|.*\?.*\.)(?:[\w.*?-]|\{[\w.*?,-]+\})+$/;
const BARE_FILE = /^(?:(?:[A-Z][a-z]+|make|docker)file|[A-Z]{6,})$/;
const ONE_FILE = /[^/]\.[^/.]+$/;
const GLOB = /[*?{]|(?:^|\/)\.{3}(?:\/|$)/;
const LINE_IN_FILE = /(?::\d+(?:[-:]\d+)*|#L\d+(?:-L?\d+)?)$/;

const LONGEST_MATCHED = 300;

const matches = (span, ...patterns) => span.length <= LONGEST_MATCHED && patterns.some((pattern) => pattern.test(span));

const mayHoldMany = (span) => span.includes('/') || matches(span, ROOT_GLOB);
const isPath = (span) => mayHoldMany(span) || matches(span, ROOT_FILE, BARE_FILE);

const plainSpansOf = (body) => spansOf(body) && [...new Set(spansOf(body).map((span) => span.replaceAll('\\', '/')).map((span) => (matches(span, LINE_IN_FILE) ? span.replace(LINE_IN_FILE, '') : span)))];

/** Every path of the Files / modules section once, or null without the section. */
export const pathsOf = (body) => plainSpansOf(body)?.filter(isPath) ?? null;

const isOneFile = (span) => matches(span, ONE_FILE) && !matches(span, GLOB);

/** Whether the section names a path that may hold more than one file: a folder, a glob or a last segment with no dot. */
export const namesTree = (body) => (plainSpansOf(body) ?? []).some((span) => mayHoldMany(span) && !isOneFile(span));

/** Whether the section names one file or more, at most `limit` and nothing else, a name with no dot included, since it may be a folder. */
export function namesFewFiles(body, limit) {
  const spans = plainSpansOf(body) ?? [];
  return spans.length > 0 && spans.length <= limit && spans.every(isOneFile);
}

/** The lower-case segments of a path before its first glob. */
function fixedSegments(path) {
  const segments = namedSegments(path.toLowerCase());
  const glob = segments.findIndex((segment) => GLOB.test(segment));
  return glob === -1 ? segments : segments.slice(0, glob);
}

/** Whether two paths are the same or one may hold the other. */
function meet(one, other) {
  const [short, long] = [fixedSegments(one), fixedSegments(other)].sort((first, second) => first.length - second.length);
  return short.every((segment, at) => segment === long[at]);
}

/** The tasks of `others`, each `{issue, files}`, that meet a path of `files`, each with those of `files` that meet it. */
export function overlapsWith(files, others) {
  return others.flatMap(({ issue, files: theirs }) => {
    const met = files.filter((file) => theirs.some((other) => meet(file, other)));
    return met.length > 0 ? [{ issue, files: met }] : [];
  });
}
