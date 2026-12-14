// The kit's own writes of a card through REST, on a real card of the board: it clears the Agent and sets it back, with no gh project and no GraphQL call.
// Needs a signed-in gh, the network and the owner's yes; it spends about 13 REST calls and leaves the Agent empty for a few seconds. It prints the old Agent first, sets it back with up to 4 tries and, when that fails, names the value to set by hand. Run by name from the repository root:
//   AUTOPILOT_LIVE_CARD=<issue> node --test kit/scripts/autopilot/live/github/card-moves.test.mjs
// Without AUTOPILOT_LIVE_CARD the case skips. The issue needs a card on the project of autopilot.config.json with an Agent set.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openProject } from '../../config/active.mjs';
import { agentRoundTrip } from './agent-round-trip.mjs';

const ISSUE = Number(process.env.AUTOPILOT_LIVE_CARD);
const SKIP = ISSUE > 0 ? false : 'set AUTOPILOT_LIVE_CARD=<issue> to move a card of the real board';

test('TC-card-catches-up-12 the kit clears the Agent of a real card and sets it back through REST only', { skip: SKIP }, () => {
  openProject(process.cwd());

  const { seen, sent } = agentRoundTrip(process.cwd(), ISSUE);

  assert.equal(seen.byRest, true, `REST does not show card ${ISSUE}: ${seen.openError ?? 'no card of the project'}`);
  assert.ok(seen.agentBefore, 'the card has no Agent to clear');
  assert.match(seen.node, /^PVTI_/);
  assert.deepEqual([seen.clear, seen.empty, seen.restore, seen.agentAfter], [{ ok: true }, null, { ok: true }, seen.agentBefore]);
  assert.equal(seen.statusAfter, seen.statusBefore);
  assert.deepEqual(sent.filter((line) => line.startsWith('gh project ') || line.startsWith('gh api graphql')), []);
});
