// A task merged on GitHub whose old card the owner sent back: the Send back pressed after a next ended the task, or before any next saw the merge, and what the cases read of the issue, the card and the row.

import assert from 'node:assert/strict';
import { ISSUE, PR, mergedWorld } from '../support.mjs';

export const WORDS = 'Rename the button.';
export const POSTED = `Owner: send back (in Russian):\n\n${WORDS}`;
export const SENT_BACK = { pr: PR, issue: ISSUE, sha: null, pulled: true, stillOpen: true, status: 'todo', mergedBefore: true, sentBack: true };

export const PRESSED_AFTER_END = { name: 'pressed after an earlier next ended the task', ended: true };
export const PRESSED_BEFORE_NEXT = { name: 'pressed before any next saw the merge', ended: false };
export const PRESSES = [PRESSED_AFTER_END, PRESSED_BEFORE_NEXT];

/** The merged world with the Send back of `WORDS` waiting as an event, after a next that ended the task when `ended`. */
export async function sentBackWorld({ ended }) {
  const world = await mergedWorld();
  if (ended) assert.equal((await world.next()).merged.length, 1);
  const event = world.service.addEvent('send_back', { issue: ISSUE, pr: PR, data: { text: WORDS } });
  const { github, service } = world;
  return {
    ...world,
    event,
    comments: () => github.comments.filter(({ issue }) => issue === ISSUE).map(({ text }) => text),
    issue: () => [github.issues[ISSUE].state, github.issues[ISSUE].labels],
    row: () => service.state.rows.find(({ issue }) => issue === ISSUE)?.status ?? null,
    acked: () => service.state.events.find(({ id }) => id === event.id).acked,
  };
}

/** Asserts the task stands sent back: the issue open with the label, the words on it once, the card in Todo, the row `todo` and the event acknowledged. */
export function assertSentBack(world) {
  assert.deepEqual(world.issue(), ['OPEN', ['reopened']]);
  assert.deepEqual(world.comments(), [POSTED]);
  assert.deepEqual([world.card()[0], world.row(), world.acked()], ['Todo', 'todo', true]);
}

export const reopenedIn = (result) => result.reopened.map(({ issue }) => issue);
