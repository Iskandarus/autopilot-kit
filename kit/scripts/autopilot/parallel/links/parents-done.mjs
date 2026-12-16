// Lists the open issues of this repository whose sub-issues are all closed, with their board column, from one REST list and the board read.

import { config } from '../../config/active.mjs';
import { restPages } from '../../gh-rest/rest.mjs';
import { boardItems } from '../project.mjs';

const LIST = 'repos/{owner}/{repo}/issues';

export const refusalLine = (error) => {
  const lines = error.message.trim().split('\n');
  return (lines[1] ?? lines[0]).trim().slice(0, 300);
};

function columnsOf(root) {
  const columns = new Map();
  for (const { content, status } of boardItems(root)) {
    const foreign = content?.repository && content.repository !== config().repository;
    if (content?.type === 'Issue' && !foreign) columns.set(content.number, status ?? '');
  }
  return columns;
}

const isDone = ({ pull_request: pull, sub_issues_summary: summary }) => !pull && summary?.total > 0 && summary.completed === summary.total;

/** `{parentsDone: [{number, title, column, parts}]}`, or `{parentsDoneNotRead}` with the first line of gh's answer when a read fails. */
export function parentsDone(root) {
  try {
    const issues = restPages(root, LIST).filter(isDone);
    const columns = issues.length > 0 ? columnsOf(root) : new Map();
    return { parentsDone: issues.map((issue) => ({ number: issue.number, title: issue.title, column: columns.get(issue.number) ?? '', parts: issue.sub_issues_summary.total })) };
  } catch (error) {
    return { parentsDoneNotRead: refusalLine(error) };
  }
}
