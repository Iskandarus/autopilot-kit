// An open task waiting for the owner whose card is archived: the merged world with issue 7012 open again, and what the cases read of the words, the card, the row and the events.

import assert from 'node:assert/strict';
import { ISSUE, PR, mergedPull, mergedWorld, wrapRunner } from '../../merged-on-github/support.mjs';

export const WORDS = 'Rename the button.';
export const SENT_BACK_WORDS = `Owner: send back (in Russian):\n\n${WORDS}`;
export const ANSWER_WORDS = `Owner's answer (in Russian):\n\n${WORDS}`;
const UNARCHIVE = 'unarchiveProjectV2Item(';

export const sendBack = (world) => world.service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: WORDS } });

/** The world of issue 7012 open with its card in Waiting for owner, archived unless `archived` is false; `pull` is pull request 7205, open by default. */
export async function archivedWorld({ archived = true, pull = mergedPull({ state: 'OPEN' }), asked = false } = {}) {
  const world = await mergedWorld({ pulls: { [PR]: pull } });
  const { github, service } = world;
  github.issues[ISSUE].state = 'OPEN';
  if (asked) assert.equal((await world.ask('Which name?', 'Keep the name (recommended)', 'Rename')).ok, true);
  if (archived) github.archived.add(ISSUE);
  world.journal.length = 0;
  github.commands.length = 0;
  return {
    ...world,
    comments: () => github.comments.filter(({ issue }) => issue === ISSUE).map(({ text }) => text),
    issue: () => [github.issues[ISSUE].state, github.issues[ISSUE].labels],
    row: () => service.state.rows.find(({ issue }) => issue === ISSUE)?.status ?? null,
    archived: () => github.archived.has(ISSUE),
    acked: (event) => service.state.events.find(({ id }) => id === event.id).acked,
  };
}

/** Asserts the task stands in Todo out of the archive: the card, the row and the acknowledged event. */
export function assertBack(world, event) {
  assert.deepEqual([world.archived(), world.card()[0], world.row(), world.acked(event)], [false, 'Todo', 'todo', true]);
}

export const issuesIn = (list) => list.map(({ issue }) => issue);

/** The GraphQL requests that unarchive a card, counted from the start of the test `t`. */
export function unarchiveCalls(t) {
  const calls = [];
  wrapRunner(t, (answer, { options }) => {
    if (String(options?.input ?? '').includes(UNARCHIVE)) calls.push(JSON.parse(options.input).variables.item);
    return answer();
  });
  return calls;
}
