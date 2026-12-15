// The issue that carries a question of no task: what `ask --new` takes, and the open issue that already holds the question or the one made for it.

import { restPages, restRead, restWrite } from '../../gh-rest/rest.mjs';
import { questionHash } from '../../parallel/issues.mjs';

const NEW = '--new';
const ISSUES = 'repos/{owner}/{repo}/issues';
const BODY = "This question to the owner belongs to no task. The question and the owner's answer are in the comments. The issue is closed once what the answer says is done.";
const BOTH = `Name an issue or use ${NEW} "<title>", not both. Nothing was posted.`;
const NO_ISSUE = `Name the issue by its number, or ask a question that belongs to no task with ${NEW} "<title>". Nothing was posted.`;
const NO_WORDS = `${NEW} needs a title and a question. Nothing was posted.`;

/** The title after `--new`, null without it, and the arguments left. */
export function takeTitle(args) {
  const at = args.indexOf(NEW);
  if (at === -1) return { title: null, rest: args };
  return { title: (args[at + 1] ?? '').replace(/\s+/g, ' ').trim(), rest: [...args.slice(0, at), ...args.slice(at + 2)] };
}

/** Why `ask` with this `title` of `--new` and these `words` names no one place for its question, or null. */
export function placeRefusal(title, words) {
  const [first = ''] = words;
  const numbered = /^[1-9]\d*$/.test(first);
  if (title === null) return numbered ? null : NO_ISSUE;
  if (numbered) return BOTH;
  return title === '' || title.startsWith('--') || first.trim() === '' || words.includes(NEW) ? NO_WORDS : null;
}

const MARKER = /<!-- autopilot question-issue [0-9a-f]{12} -->$/;
const markerOf = (title, question) => `<!-- autopilot question-issue ${questionHash(`${title}\n${question}`)} -->`;

/** The first words of an error on one line. */
export const lineOf = (error) => error.message.replace(/\s+/g, ' ').trim().slice(0, 300);

/** Whether `body` is the one of an issue made for a question of no task. */
export const isQuestionBody = (body) => MARKER.test(body.trimEnd());

const unsure = ({ number, user }, error) => `Issue ${number} of ${user?.login ?? 'an unknown account'} carries the marker of this question, but gh could not say which account it is signed in with (${lineOf(error)}), so nobody knows whether this step made the issue. Nothing was sent to the owner. If it is the one of the question, put the question on it with ask ${number}; otherwise close it and call ask --new again.`;

/** The open issue whose body ends with the `marker` as `{found}`: one `isKept(number)` knows, else the oldest one the signed-in account made itself, as anyone can copy a marker into an issue of their own; with the `refusal` when that account cannot be read. */
function openIssueOf(root, marker, isKept) {
  const marked = restPages(root, ISSUES).filter((issue) => !issue.pull_request && (issue.body ?? '').trimEnd().endsWith(marker)).sort((a, b) => a.number - b.number);
  const kept = marked.find(({ number }) => isKept(number));
  if (kept || marked.length === 0) return { found: kept };
  try {
    const { login } = restRead(root, 'user');
    return { found: marked.find(({ user }) => login && user?.login === login) };
  } catch (error) {
    return { found: marked[0], refusal: unsure(marked[0], error) };
  }
}

/** The issue of the `question` asked under `title` as `{issue, title, made}`, made when no open one holds it, or `{issue, refusal}` when an open one may be somebody else's. */
export function questionIssue(root, title, question, isKept) {
  const marker = markerOf(title, question);
  const { found, refusal } = openIssueOf(root, marker, isKept);
  if (refusal) return { issue: found.number, refusal };
  if (found) return { issue: found.number, title: found.title, made: false };
  const created = JSON.parse(restWrite(root, 'POST', ISSUES, { title, body: `${BODY}\n\n${marker}` }));
  return { issue: created.number, title: created.title, made: true };
}
