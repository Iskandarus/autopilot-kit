// The kit's own writes of a card through REST, on a real card of the board: it clears the Agent and sets it back, with no gh project and no GraphQL call.
// Needs a signed-in gh, the network and the owner's yes; it spends about 12 REST calls and leaves the Agent empty for a few seconds, setting it back in finally. Run by name from the repository root:
//   AUTOPILOT_LIVE_CARD=<issue> node --test kit/scripts/autopilot/live/github/card-moves.test.mjs
// Without AUTOPILOT_LIVE_CARD the case skips. The issue needs a card on the project of autopilot.config.json with an Agent set.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openProject } from '../../config/active.mjs';
import { AGENT_FIELD, NO_AGENT, trySetAgent } from '../../parallel/agent.mjs';
import { openCard } from '../../parallel/card/open.mjs';
import { readSelect } from '../../parallel/fields/select.mjs';
import { readCardOrThrow } from '../../parallel/project.mjs';
import { replaceRunner, systemRun } from '../../shell.mjs';

const ISSUE = Number(process.env.AUTOPILOT_LIVE_CARD);
const SKIP = ISSUE > 0 ? false : 'set AUTOPILOT_LIVE_CARD=<issue> to move a card of the real board';
const root = process.cwd();

test('TC-card-catches-up-12 the kit clears the Agent of a real card and sets it back through REST only', { skip: SKIP }, () => {
  openProject(root);
  const sent = [];
  const replaced = replaceRunner((command, args, options) => {
    sent.push([command, ...args].join(' '));
    return systemRun(command, args, options);
  });
  const seen = {};
  let opened;
  let cleared = false;
  try {
    opened = openCard(root, ISSUE);
    seen.node = opened.card?.itemId;
    seen.byRest = Boolean(opened.card?.rest);
    if (seen.byRest) {
      seen.agentBefore = readSelect(root, ISSUE, AGENT_FIELD, opened);
      seen.statusBefore = readCardOrThrow(root, ISSUE).status;
    }
    if (seen.agentBefore) {
      cleared = true;
      seen.clear = trySetAgent(root, ISSUE, NO_AGENT, opened);
      seen.empty = readSelect(root, ISSUE, AGENT_FIELD, opened);
    }
  } finally {
    if (cleared) {
      seen.restore = trySetAgent(root, ISSUE, seen.agentBefore, opened);
      seen.agentAfter = readSelect(root, ISSUE, AGENT_FIELD, opened);
      seen.statusAfter = readCardOrThrow(root, ISSUE).status;
    }
    replaceRunner(replaced);
  }

  assert.equal(seen.byRest, true, 'REST does not show the card');
  assert.ok(seen.agentBefore, 'the card has no Agent to clear');
  assert.match(seen.node, /^PVTI_/);
  assert.deepEqual([seen.clear, seen.empty, seen.restore, seen.agentAfter], [{ ok: true }, null, { ok: true }, seen.agentBefore]);
  assert.equal(seen.statusAfter, seen.statusBefore);
  assert.deepEqual(sent.filter((line) => line.startsWith('gh project ') || line.startsWith('gh api graphql')), []);
});
