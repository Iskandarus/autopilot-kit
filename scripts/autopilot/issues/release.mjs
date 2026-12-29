// Whether an issue or a pull request of an author outside the repository's people is held: until the owner's label releases it, and again once an editor not trusted changes its body at or after that label.

import { config } from '../config/active.mjs';
import { issuePath, restPages } from '../gh-rest/rest.mjs';
import { graphql } from '../parallel/fields/graphql.mjs';
import { isReleased, RELEASE_LABEL } from './authors.mjs';

export const EDIT_FIELDS = 'lastEditedAt editor { login }';

const FAILED_LINE = / failed(?: \(tried \d+ times\))?:$/;

/** The first line of gh's own output in an error of a failed command, else the error's first line. */
function refusalLine(error) {
  const lines = error.message.split('\n').map((line) => line.trim()).filter(Boolean);
  const at = lines.findIndex((line) => FAILED_LINE.test(line));
  return (lines[at + 1] ?? lines[0] ?? 'no reason given').slice(0, 300);
}

const seconds = (time) => Math.floor(Date.parse(time) / 1000);

/** `{editedAt, editor}` of an issue as GraphQL answers its last edit; both null for a body never edited. */
export const editOf = (issue) => ({ editedAt: issue.lastEditedAt ?? null, editor: issue.editor?.login ?? null });

const EDIT_OF_EITHER = ['Issue', 'PullRequest'].map((type) => `... on ${type} { ${EDIT_FIELDS} }`).join(' ');

/** The last edit of the body of an issue or a pull request from one small GraphQL read, or `{refusal}` when it cannot be read. */
function editRead(root, number) {
  try {
    const [owner, name] = config().repository.split('/');
    const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { i0: issueOrPullRequest(number: ${Number(number)}) { ${EDIT_OF_EITHER} } } }`;
    const issue = graphql(root, query, { owner, name }).data?.repository?.i0;
    if (!issue) throw new Error(`the answer holds no issue ${number}`);
    return editOf(issue);
  } catch (error) {
    return { refusal: error };
  }
}

/** The time of the newest `labeled` event of the release label, null when there is none; throws when the events cannot be read. */
function releasedAt(root, number) {
  const times = restPages(root, issuePath(number, '/events'))
    .filter((event) => event.event === 'labeled' && event.label?.name === RELEASE_LABEL && typeof event.created_at === 'string')
    .map((event) => event.created_at);
  return times.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
}

const heldWith = (number, why, error) => ({ held: true, warning: `Issue ${number} is held although it has the label ${RELEASE_LABEL}, since ${why}${error ? `: ${refusalLine(error)}` : '.'}`, ...(error ? { unread: true } : {}) });

function editHold(root, judge, number, edit) {
  if (edit.refusal) return heldWith(number, 'its last edit could not be read', edit.refusal);
  if (!edit.editedAt || (edit.editor && judge.trusts({ author: edit.editor, association: null }))) return { held: false, warning: null };
  let at;
  try {
    at = releasedAt(root, number);
  } catch (error) {
    return heldWith(number, 'the time of that label could not be read', error);
  }
  if (at === null) return heldWith(number, 'no event of that label could be found');
  return { held: !(seconds(edit.editedAt) < seconds(at)), warning: null };
}

/** `{held, warning, unread}` of an issue `{author, association, labels}`, `unread` when a failed read holds it: held for an author the judge does not trust, unless released and not edited since by an editor not trusted; `edit` is read when not given. */
export function holdOf(root, judge, number, issue, edit) {
  if (judge.trusts(issue)) return { held: false, warning: null };
  if (!isReleased(issue.labels)) return { held: true, warning: null };
  return editHold(root, judge, number, edit ?? editRead(root, number));
}
