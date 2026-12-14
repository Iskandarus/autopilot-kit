// What GitHub answers to a write of an archived card: it archives the card, writes the column it stands in through one REST PATCH and one gh project item-edit, and un-archives it in finally.
// Needs a signed-in gh, the network and the owner's yes; it spends about 6 calls and keeps the card archived for a few seconds. Run by name from the repository root:
//   AUTOPILOT_LIVE_ARCHIVED=<issue> node --test kit/scripts/autopilot/live/github/archived-card.test.mjs
// Without AUTOPILOT_LIVE_ARCHIVED the case skips. The issue needs a card in the column Done of the project of autopilot.config.json that is not archived.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openProject } from '../../config/active.mjs';
import { fieldNamed, optionNamed } from '../../gh-rest/cards.mjs';
import { restSend } from '../../gh-rest/rest.mjs';
import { openCard } from '../../parallel/card/open.mjs';
import { STATUS_FIELD, graphqlCardOrThrow, statusMeta } from '../../parallel/card/graphql.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { run } from '../../shell.mjs';

const ISSUE = Number(process.env.AUTOPILOT_LIVE_ARCHIVED);
const SKIP = ISSUE > 0 ? false : 'set AUTOPILOT_LIVE_ARCHIVED=<issue> to archive and write a card of the real board';
const RESTORE_TRIES = 4;
const RESTORE_PAUSE_MS = 3000;

const mutation = (name) => `mutation($project: ID!, $item: ID!) { ${name}(input: {projectId: $project, itemId: $item}) { item { id } } }`;

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function report(label, result) {
  const text = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  const http = text.match(/\(HTTP (\d{3})\)/)?.[1] ?? (result.ok ? 'none (the call succeeded)' : 'none');
  console.log(`${label}: exit code ${result.status}, HTTP status ${http}, timed out ${result.timedOut}`);
  for (const line of text.split('\n').filter((entry) => entry.trim())) console.log(`  ${line.slice(0, 300)}`);
  return result;
}

function setArchived(root, meta, itemId, archived) {
  const args = ['api', 'graphql', '-F', 'query=@-', '-F', `project=${meta.projectId}`, '-F', `item=${itemId}`];
  return report(archived ? 'archive' : 'un-archive', run('gh', args, { cwd: root, input: mutation(archived ? 'archiveProjectV2Item' : 'unarchiveProjectV2Item') }));
}

const stillArchived = (root) => {
  try {
    return graphqlCardOrThrow(root, ISSUE).archived;
  } catch {
    return null;
  }
};

function unarchive(root, meta, itemId) {
  for (let attempt = 1; attempt <= RESTORE_TRIES; attempt += 1) {
    const result = setArchived(root, meta, itemId, false);
    if (result.ok && stillArchived(root) === false) return;
    if (attempt < RESTORE_TRIES) pause(RESTORE_PAUSE_MS);
  }
  console.log(`THE CARD OF ISSUE ${ISSUE} IS STILL ARCHIVED: un-archive its item ${itemId} by hand.`);
}

function refuse(root) {
  const card = graphqlCardOrThrow(root, ISSUE);
  if (!card) return `issue ${ISSUE} has no card on the project`;
  if (card.archived) return `the card of issue ${ISSUE} is archived already`;
  if (card.status !== STATUS.done) return `the card of issue ${ISSUE} stands in "${card.status}", not in ${STATUS.done}`;
  return null;
}

function writes(root, meta, opened) {
  const { project, id } = opened.card.rest;
  const field = fieldNamed(project, STATUS_FIELD);
  const column = optionNamed(field, STATUS.done);
  const patch = report('REST PATCH', restSend(root, 'PATCH', `${project.path}/items/${id}`, { fields: [{ id: field.id, value: column.id }] }));
  const option = meta.options.find((candidate) => candidate.name === STATUS.done);
  const edit = ['project', 'item-edit', '--id', opened.card.itemId, '--project-id', meta.projectId, '--field-id', meta.fieldId, '--single-select-option-id', option.id];
  const itemEdit = report('gh project item-edit', run('gh', edit, { cwd: root }));
  return { patch, itemEdit };
}

test('TC-close-archived-card-04 GitHub answers a write of an archived card, and the card is not archived at the end', { skip: SKIP }, () => {
  const root = process.cwd();
  openProject(root);
  const refusal = refuse(root);
  assert.equal(refusal, null, refusal ?? '');
  const opened = openCard(root, ISSUE);
  assert.ok(opened.card?.rest, `REST does not show card ${ISSUE}: ${opened.error?.message ?? 'no card of the project'}`);
  const meta = statusMeta(root);
  const { itemId } = opened.card;
  let archived = false;
  try {
    archived = setArchived(root, meta, itemId, true).ok;
    assert.equal(archived, true, 'the card could not be archived, so nothing was written');
    assert.equal(graphqlCardOrThrow(root, ISSUE).archived, true);
    const { patch, itemEdit } = writes(root, meta, opened);
    console.log(`Answers: REST PATCH ok ${patch.ok}, item-edit ok ${itemEdit.ok}`);
  } finally {
    unarchive(root, meta, itemId);
    console.log(`The card of issue ${ISSUE} is archived at the end: ${stillArchived(root)}`);
  }
  assert.equal(graphqlCardOrThrow(root, ISSUE).archived, false);
});
