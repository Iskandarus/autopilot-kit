// The fixture of the card-head cases: the pull-head world of issue 7012 and pull request 7205 at commit A of real git, with what the fake service was asked on POST /api/cards.

import { issueUrl } from '../../../support/fake-github.mjs';
import { ISSUE, PR } from '../support.mjs';
import { pushedWorld } from '../head/support.mjs';

export const SUMMARY = ['Adds', 'pause.'];

/** The card ready posts for `head`, as the fake service stores it. */
export const cardOf = (head) => ({ issue: ISSUE, pr: PR, title: 'Gates', summary: 'Adds pause.', url: issueUrl(ISSUE), head });

/** The world of `pushedWorld` with `cardPosts()`, the number of POST /api/cards the service got, `readyCard(...flags)`, ready with the summary "Adds pause.", and `row()`, the status of the issue's row. */
export async function cardWorld() {
  const world = await pushedWorld();
  return {
    ...world,
    cardPosts: () => world.service.state.requests.filter((line) => line === 'POST /api/cards').length,
    readyCard: (...flags) => world.ready(...SUMMARY, ...flags),
    row: () => world.service.state.rows.find(({ issue }) => issue === ISSUE)?.status,
  };
}
