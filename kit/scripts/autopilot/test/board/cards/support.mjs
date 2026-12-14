// A card of issue 7012 on the fake board with its row in the fake service, for the cases of a card moved through REST.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { stepOf } from '../../../parallel/tasks.mjs';
import { openJournal } from '../../owner/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const ISSUE = 7012;
export const PR = 7205;
export const TITLE = 'Pause an upload';
export const BRANCH = 'flutter/pause-upload';

/** The fake world of the card in `board`, its row in the matching step; `limitOut` refuses every GraphQL and gh project call from the start. */
export async function cardWorld({ board = 'In review', agent = 'flutter', limitOut = false, worktree = true, alsoOnBoard = {}, issues = {}, ...options } = {}) {
  const journal = [];
  const service = await fakeService({ journal, rows: [{ issue: ISSUE, title: TITLE, status: stepOf(board) }] });
  const github = fakeGitHub({ journal, issues: { [ISSUE]: { state: 'OPEN', labels: [], title: TITLE }, ...issues }, board: { [ISSUE]: board, ...alsoOnBoard }, agents: agent ? { [ISSUE]: agent } : {}, pulls: { [PR]: { branch: BRANCH, closes: [ISSUE] } }, ...options });
  github.limitOut = limitOut;
  const context = { ...mainFolder(), service: service.client() };
  if (worktree) worktreeFolder(context.root, BRANCH);
  const events = openJournal(github);
  return {
    service,
    github,
    context,
    events,
    journal,
    close: () => service.close(),
    state: () => ({ column: github.board.get(ISSUE) ?? '', agent: github.agents.get(ISSUE) ?? null, testOn: github.testOn.get(ISSUE) ?? null, row: service.state.rows.find((row) => row.issue === ISSUE)?.status ?? null }),
  };
}

/** The commands of gh project and GraphQL the world's runner saw. */
export const oldWayCommands = (github) => github.commands.filter((line) => line.startsWith('gh project ') || line.startsWith('gh api graphql'));
