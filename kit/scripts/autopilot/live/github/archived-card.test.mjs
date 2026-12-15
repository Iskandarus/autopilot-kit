// What GitHub answers to a write of an archived card: it archives the card, writes the column it stands in through one REST PATCH and one gh project item-edit, and un-archives it at the end.
// Needs a signed-in gh, the network and the owner's yes; it spends about 6 calls and keeps the card archived for a few seconds. Run by name from the repository root:
//   AUTOPILOT_LIVE_ARCHIVED=<issue> node --test kit/scripts/autopilot/live/github/archived-card.test.mjs
// Without AUTOPILOT_LIVE_ARCHIVED the case skips. The issue must be CLOSED and its card must stand in the column Done of the project of autopilot.config.json, not archived.
// Before the archive it prints the issue, the item id and the command that undoes it by hand; every gh call has a time limit and none is repeated after a pause.
// The un-archive is decided on a read of the card, and the last line printed says whether the card is out of the archive, with the command to undo it by hand when it is not or cannot be read.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config, openProject } from '../../config/active.mjs';
import { fieldNamed, optionNamed } from '../../gh-rest/cards.mjs';
import { restSend } from '../../gh-rest/rest.mjs';
import { openCard } from '../../parallel/card/open.mjs';
import { STATUS_FIELD, graphqlCardOrThrow, statusMeta } from '../../parallel/card/graphql.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { replacePause, replaceRunner, run, systemRun } from '../../shell.mjs';

const ISSUE = Number(process.env.AUTOPILOT_LIVE_ARCHIVED);
const SKIP = ISSUE > 0 ? false : 'set AUTOPILOT_LIVE_ARCHIVED=<issue> to archive and write a card of the real board';
const CALL_LIMIT_MS = 30_000;
const RESTORE_TRIES = 4;
const RESTORE_PAUSE_MS = 3000;

const mutation = (name) => `mutation($project: ID!, $item: ID!) { ${name}(input: {projectId: $project, itemId: $item}) { item { id } } }`;

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const withLimit = (command, args, options = {}) => systemRun(command, args, { ...options, timeoutMs: options.timeoutMs ?? CALL_LIMIT_MS });

const undoCommand = (itemId) => `gh project item-archive ${config().project.number} --owner ${config().project.owner} --id ${itemId} --undo`;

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

function archivedNow(root) {
  try {
    return graphqlCardOrThrow(root, ISSUE)?.archived ?? null;
  } catch {
    return null;
  }
}

function confirmedNotArchived(root) {
  const first = archivedNow(root);
  if (first !== false) return first;
  pause(RESTORE_PAUSE_MS);
  return archivedNow(root);
}

/** Brings the card out of the archive, deciding on a read of the card; answers true, false or null when the card could not be read. */
export function restore(root, meta, itemId, archiveReported) {
  let state = archiveReported ? archivedNow(root) : confirmedNotArchived(root);
  for (let attempt = 1; attempt <= RESTORE_TRIES && state !== false; attempt += 1) {
    setArchived(root, meta, itemId, false);
    pause(RESTORE_PAUSE_MS);
    state = archivedNow(root);
  }
  const undo = `to undo by hand: ${undoCommand(itemId)}`;
  if (state === false) console.log(`The card of issue ${ISSUE} is not archived at the end (item ${itemId}).`);
  else if (state === true) console.log(`THE CARD OF ISSUE ${ISSUE} IS ARCHIVED: item ${itemId}, ${undo}`);
  else console.log(`THE CARD OF ISSUE ${ISSUE} COULD NOT BE READ, so it may still be archived: item ${itemId}, ${undo}`);
  return state;
}

function refuse(root) {
  const issue = run('gh', ['issue', 'view', String(ISSUE), '--json', 'state'], { cwd: root });
  if (!issue.ok) return `the issue ${ISSUE} could not be read: ${issue.stderr.trim()}`;
  if (JSON.parse(issue.stdout).state !== 'CLOSED') return `issue ${ISSUE} is not closed`;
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
  const replacedRunner = replaceRunner(withLimit);
  const replacedPause = replacePause(() => {});
  let state = null;
  try {
    openProject(root);
    const refusal = refuse(root);
    assert.equal(refusal, null, refusal ?? '');
    const opened = openCard(root, ISSUE);
    assert.ok(opened.card?.rest, `REST does not show card ${ISSUE}: ${opened.error?.message ?? 'no card of the project'}`);
    const meta = statusMeta(root);
    const { itemId } = opened.card;
    console.log(`ARCHIVING the card of issue ${ISSUE}, item ${itemId}; to undo by hand: ${undoCommand(itemId)}`);
    let reported = false;
    try {
      reported = setArchived(root, meta, itemId, true).ok;
      assert.equal(reported, true, 'the archive did not report success, so nothing was written');
      assert.equal(archivedNow(root), true);
      const { patch, itemEdit } = writes(root, meta, opened);
      console.log(`Answers: REST PATCH ok ${patch.ok}, item-edit ok ${itemEdit.ok}`);
    } finally {
      state = restore(root, meta, itemId, reported);
    }
  } finally {
    replacePause(replacedPause);
    replaceRunner(replacedRunner);
  }
  assert.equal(state, false, 'the card is not confirmed out of the archive, see the last lines above');
});
