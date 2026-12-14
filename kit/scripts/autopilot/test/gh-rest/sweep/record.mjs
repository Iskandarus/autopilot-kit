// Records the gh calls of a step with their stdin, to tell a call to issues or pull requests from the board's commands.

import { replaceRunner } from '../../../shell.mjs';

const ISSUE_OR_PULL = /^gh (issue|pr) /;
const BOARD = /^gh (project |api graphql|api (--method \w+ )?(users|orgs)\/\S+\/projectsV2\/)/;
const CLOSING_READ = 'closingIssuesReferences';

function queryOf(input) {
  try {
    return JSON.parse(input).query ?? '';
  } catch {
    return '';
  }
}

export const issueOrPullLines = (lines) => lines.filter((line) => ISSUE_OR_PULL.test(line));

/** The board's commands among `lines`: gh project and gh api graphql, but the closing-references read of a pull request. */
export const boardLines = (calls) => calls.filter(({ line, query = '' }) => BOARD.test(line) && !query.includes(CLOSING_READ)).map(({ line }) => line);

/** Wraps the runner in place, so every gh call after it is kept with its GraphQL query. */
export function recordGh() {
  const calls = [];
  const inner = replaceRunner(null);
  replaceRunner((command, args, options = {}) => {
    if (command === 'gh') calls.push({ line: ['gh', ...args].join(' '), query: queryOf(options.input) });
    return inner(command, args, options);
  });
  return {
    issueOrPull: () => issueOrPullLines(calls.map(({ line }) => line)),
    board: () => boardLines(calls),
  };
}
