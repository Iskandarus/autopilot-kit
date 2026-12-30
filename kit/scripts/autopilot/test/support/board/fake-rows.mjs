// The batched read of the roadmap rows' issues on the fake GitHub: one alias per issue with its state, body, author, last edit, labels and cards, the author as restAuthor gives it and the edit from the issue's editedAt and editor (null by default); the single read of the last edit, by issue or issueOrPullRequest, is answered the same way, where issue finds no issue marked `pull`, as on GitHub. An issue marked `missing` answers null with a NOT_FOUND error, and one with `nulled` fields, each a name or a path such as `projectItems.nodes.0.status`, answers them null with an error each, and its parent is that of model.parents in the repository model.linkRepositories names for it; then the call exits 1 with the data it has, as gh does.

import { config } from '../../../config/active.mjs';
import { restAuthor } from '../rest/routes/issues.mjs';

const ALIAS = /i(\d+): (issue|issueOrPullRequest)\(number: (\d+)\)/g;

export const isRowsRead = (query) => /i0: issue(?:OrPullRequest)?\(number: \d+\)/.test(query) && (query.includes('projectItems(') || query.includes('lastEditedAt'));

const named = (name) => (name ? { name } : null);

export const projectOf = (number, login) => ({ number, owner: login === null ? null : login ? { login } : {} });

function graphqlAuthor(issue) {
  const { user, author_association: association } = restAuthor(issue);
  return { author: user, ...(association ? { authorAssociation: association } : {}) };
}

export function fakeRows(model, issueOf) {
  const onBoard = (number) => model.board.has(number) || model.agents.has(number) || model.testOn.has(number);

  function ownCard(number) {
    const { number: projectNumber, owner } = config().project;
    return { id: `ITEM-${number}`, isArchived: model.archived.has(number), project: projectOf(projectNumber, owner), status: named(model.board.get(number)), agent: named(model.agents.get(number)), testOn: named(model.testOn.get(number)) };
  }

  function foreignCards(number) {
    return (model.foreignCards[number] ?? []).map(({ project, status, owner = config().project.owner }) => ({ id: `OTHER-${number}-${project}`, isArchived: false, project: projectOf(project, owner), status: named(status), agent: null, testOn: null }));
  }

  const parentAnswer = (number) => (number ? { number, repository: { nameWithOwner: model.linkRepositories?.[number] ?? config().repository } } : null);

  function issueAnswer(number) {
    const issue = issueOf(number);
    const cards = [...foreignCards(number), ...(onBoard(number) ? [ownCard(number)] : [])];
    return { state: issue.state, body: issue.body, ...graphqlAuthor(issue), parent: parentAnswer(model.parents[number]), lastEditedAt: issue.editedAt ?? null, editor: issue.editor ? { login: issue.editor } : null, labels: { nodes: issue.labels.map((name) => ({ name })) }, projectItems: { nodes: cards } };
  }

  return function rowsRead(input) {
    const { query } = JSON.parse(input);
    if (model.rowsReadRefusal) return { ok: false, status: 1, timedOut: false, stdout: '', stderr: model.rowsReadRefusal };
    model.rowsReads += 1;
    const repository = {};
    const errors = [];
    for (const [, index, field, number] of query.matchAll(ALIAS)) {
      const missing = model.issues[number]?.missing === true || (field === 'issue' && model.issues[number]?.pull === true);
      repository[`i${index}`] = missing ? null : issueAnswer(Number(number));
      if (missing) errors.push({ type: 'NOT_FOUND', path: ['repository', `i${index}`], message: `Could not resolve to an Issue with the number of ${number}.` });
      for (const nulled of missing ? [] : model.issues[number]?.nulled ?? []) {
        const path = nulled.split('.');
        path.slice(0, -1).reduce((holder, key) => holder[key], repository[`i${index}`])[path.at(-1)] = null;
        errors.push({ path: ['repository', `i${index}`, ...path], message: `Something went wrong while executing your query on ${nulled}.` });
      }
    }
    const stdout = JSON.stringify({ data: { repository }, ...(errors.length > 0 ? { errors } : {}) });
    if (errors.length === 0) return { ok: true, status: 0, timedOut: false, stdout, stderr: '' };
    return { ok: false, status: 1, timedOut: false, stdout, stderr: `GraphQL: ${errors.map((error) => error.message).join(', ')}` };
  };
}
