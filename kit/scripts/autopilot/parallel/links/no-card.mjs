// Lists the open issues of this repository that have no card on the project board, from one REST list.

import { restPages } from '../../gh-rest/rest.mjs';

const LIST = 'repos/{owner}/{repo}/issues';

const firstLine = (error) => error.message.trim().replace(/\s+/g, ' ').slice(0, 300);

/** `{noCard: [{issue, title, labels, author, association}]}` in ascending issue number, or `{noCardNotRead}` when the read fails. */
export function noCard(root, onBoard) {
  try {
    const found = restPages(root, LIST)
      .filter((issue) => !issue.pull_request && !onBoard.has(issue.number))
      .map((issue) => ({ issue: issue.number, title: issue.title, labels: (issue.labels ?? []).map((label) => label.name ?? label), author: issue.user?.login ?? null, association: issue.author_association ?? null }))
      .sort((a, b) => a.issue - b.issue);
    return { noCard: found };
  } catch (error) {
    return { noCardNotRead: firstLine(error) };
  }
}
