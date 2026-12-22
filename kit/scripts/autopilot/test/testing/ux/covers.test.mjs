import { ISSUE, UI_FILE, WAYS, notCheckedBy, report, uxWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { patchIdOf } from '../../../parallel/testing/verdicts.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const LOST = [
  { name: 'the section was turned on after the pass', options: { ux: null }, pass: () => world.done('desktop', 'pass'), then: () => world.turnOn() },
  { name: 'the record of the report was lost', options: {}, pass: () => world.done('desktop', 'pass', report()), then: () => rmSync(world.storedPath()) },
];

for (const { name, options, pass, then } of LOST) {
  test(`when ${name}, the command ready names brings the card to a tester and its report lets ready pass`, async () => {
    world = await uxWorld({ testers: ['desktop'], ...options });
    world.inTest('desktop');
    assert.equal((await pass()).next, 'ready');
    then();

    assert.match((await world.ready()).reason, /status 501 readytest --test-on <Desktop\|Mobile\|Both> /);
    const queued = await world.queue('Desktop');
    assert.equal(queued.next, undefined, 'the card went straight back to ready');
    assert.equal(world.github.board.get(ISSUE), 'Ready for test');
    assert.equal(world.github.testOn.get(ISSUE), 'Desktop');
    const taken = await world.call('test-take', 'desktop');
    assert.deepEqual(taken, { ok: true, issue: ISSUE, head: world.head });
    assert.equal(world.github.board.get(ISSUE), 'In test');
    assert.equal((await world.done('desktop', 'pass', report())).next, 'ready');

    const answer = await world.ready();
    assert.equal(answer.ok, true, answer.reason);
    assert.deepEqual(answer.ux, { rules: 8, notChecked: notCheckedBy('desktop') });
  });
}

test('a pass with no report of its own group leaves that group to check after the report of the other', async () => {
  world = await uxWorld({ testers: ['desktop', 'mobile'], ux: null });
  world.inTest('mobile');
  await world.queue('Both');
  world.inTest('mobile');
  await world.done('mobile', 'pass');
  world.turnOn();
  world.inTest('desktop');

  const done = await world.done('desktop', 'pass', report());

  assert.equal(done.status, 'readytest', JSON.stringify(done));
  assert.equal(done.testOn, 'Mobile');
});

for (const { way, options, prepare, give } of WAYS) {
  test(`a report given with ${way} counts when .gitattributes of the branch changes how its diff is read`, async () => {
    world = await uxWorld({ ...options, files: { [UI_FILE]: 'home', '.gitattributes': 'kit/ui/*.txt -diff' } });
    const inMain = patchIdOf(world.root, world.head);
    const inWorktree = patchIdOf(world.worktree, world.head);
    assert.notEqual(inWorktree, inMain);
    prepare(world);

    const given = await give(world, 'pass', report());

    assert.equal(given.ok, true, given.reason);
    assert.deepEqual(world.stored(), [`${inMain}.json`]);
    for (const event of world.events('qa')) assert.equal(event.patchId, inWorktree);
    const answer = await world.ready();
    assert.equal(answer.ok, true, answer.reason);
  });
}
