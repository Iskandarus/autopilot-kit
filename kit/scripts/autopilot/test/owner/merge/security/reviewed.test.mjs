import { ISSUE, reviewWorld } from '../../review/support.mjs';
import { ON } from '../step/support.mjs';
import { LISTED, MAY_AGREE, SECURITY, SVC, SVC_FILE, body501 } from '../../plan/paths/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { strengthOf } from '../../../../shift/launch/strength.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const BODY = `${body501(SVC)}\n## Files / modules\n\n- \`${SVC_FILE}\`\n`;

test('TC-agreed-security-paths-05 an agreed security path keeps the strong design, author and review, and a pass of the Lead alone never merges it', async () => {
  world = await reviewWorld({
    autoMerge: { ...ON, ownerPaths: LISTED, ...MAY_AGREE },
    config: { securityPaths: [{ name: SECURITY, paths: [SVC] }] },
    bodies: { [ISSUE]: BODY },
    files: { [SVC_FILE]: 'one' },
  });
  assert.deepEqual((await world.call('plan', '--task', ISSUE)).ownerPaths, [SVC]);

  assert.deepEqual(await world.reviewer(), { ok: true, issue: ISSUE, head: world.headNow(), by: 'reviewer', tier: 'strong', reason: 'kit/svc/a.mjs is a security path (the service)' });
  for (const role of ['test-designer', 'core']) assert.equal(strengthOf(world.root, { role, body: BODY }).tier, 'strong', role);

  assert.equal((await world.verdict('pass', '--by', 'lead')).ok, true);
  const refused = await world.merge();
  assert.deepEqual({ ok: refused.ok, code: refused.code }, { ok: false, code: 'notReviewed' });
  assert.deepEqual(world.puts(), []);

  assert.equal((await world.verdict('pass')).ok, true);
  assert.equal((await world.merge()).code, undefined, 'the pass of the reviewer was the one rule left');
});
