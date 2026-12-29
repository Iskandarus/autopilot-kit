import { ISSUE } from '../../merge/step/support.mjs';
import { T1, T2, W1, W2, planShown } from '../card/support.mjs';
import { agreedShown, russianFor } from '../chat/support.mjs';
import { HASHES, MAY_AGREE, SVC, pathsWorld, taskLine } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';

const SKILLS = 'kit/.claude/skills/';
const BOTH = [SVC, SKILLS];
const MARK = text('planTaskSecurityTitle');
const folderLine = (key, path) => text(key, { paths: text('planOwnerFolder', { path }) });
const SHOWN_501 = [`${MARK} ${T1}`, folderLine('planTaskSecurityPaths', SVC), folderLine('planTaskOwnerPaths', SKILLS), W1].join('\n');
const SHOWN_502 = `${T2}\n${W2}`;
const SHOWN = `\n\n#501 core/x-one: ${SHOWN_501}\n\n#502 docs/x-docs: ${SHOWN_502}`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const given = (ownerPaths, more) => russianFor({ ...HASHES, ownerPaths: { [ISSUE]: ownerPaths } }, more);

const assertRecorded = () => {
  const [record] = world.records();
  assert.equal(taskLine(record, ISSUE), `Task: 501 core/x-one ${HASHES.tasks[ISSUE]} kit/svc/, kit/.claude/skills/`);
  assert.equal(taskLine(record, 502), `Task: 502 docs/x-docs ${HASHES.tasks[502]}`);
};

test('TC-agreed-security-paths-04 a proposed plan marks the title of 501 and names its security path on a line of its own, in the notices and on the card, and the press records both paths', async () => {
  world = await pathsWorld({ agreed: false, setting: MAY_AGREE, line: BOTH.join(', ') });

  const proposed = await world.withFile('--propose', given(BOTH));

  assert.equal(proposed.ok, true, proposed.reason);
  assert.ok(planShown(world.notices()).endsWith(SHOWN));
  assert.deepEqual(world.service.state.plans.at(-1).tasks.map(({ issue, doneWhen }) => [issue, doneWhen]), [[ISSUE, SHOWN_501], [502, SHOWN_502]]);
  await world.press();
  assertRecorded();
});

test('TC-agreed-security-paths-04 the notices of an agreement in the chat carry the same mark and lines', async () => {
  world = await pathsWorld({ setting: MAY_AGREE, line: BOTH.join(', ') });

  assert.ok(agreedShown(world.notices()).endsWith(SHOWN));
  assertRecorded();
});

test('a task with security paths alone has no line of the other owner paths, and one with owner paths alone has no mark', async () => {
  world = await pathsWorld({ setting: MAY_AGREE, line: SVC, other: SKILLS });

  assert.ok(agreedShown(world.notices()).endsWith(`: ${MARK} ${T1}\n${folderLine('planTaskSecurityPaths', SVC)}\n${W1}\n\n#502 docs/x-docs: ${T2}\n${folderLine('planTaskOwnerPaths', SKILLS)}\n${W2}`));
});

test('the mark counts in the 100 characters of a title on the card', async () => {
  world = await pathsWorld({ agreed: false, setting: MAY_AGREE, line: SVC });
  const longest = 100 - MARK.length - 1;
  const propose = (length) => world.withFile('--propose', given([SVC], { tasks: { [ISSUE]: { title: T1.padEnd(length, 'x') } } }));

  assert.equal((await propose(longest + 1)).reason, 'The service would refuse the card, so nothing was sent: tasks[0].title: the Russian title of 501 with the mark of its security paths has 101 characters, and a card shows 100.');
  assert.deepEqual(world.sent(), []);
  assert.equal((await propose(longest)).ok, true);
});
