import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { ISSUE, cardWorld } from './support.mjs';

const worlds = [];

afterEach(async () => {
  for (const world of worlds.splice(0)) await world.close();
});

const made = async (options) => {
  const world = await cardWorld(options);
  worlds.push(world);
  return world;
};

const patches = (world) => world.github.commands.filter((line) => line.includes('--method PATCH'));
const projectCommands = (world, verb) => world.github.commands.filter((line) => line.startsWith(`gh project ${verb}`));
const blocked = (world) => steps.status(world.context, [String(ISSUE), 'blocked']);

async function withoutCard(options = {}) {
  const world = await made({ agent: null, ...options });
  world.github.board.delete(ISSUE);
  return world;
}

test('TC-card-catches-up-09 an issue with no card is added and moved by gh project, and no PATCH is sent', async () => {
  const world = await withoutCard();

  const result = await blocked(world);

  assert.equal(result.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Blocked');
  assert.equal(projectCommands(world, 'item-add').length, 1);
  assert.equal(projectCommands(world, 'item-edit').length, 1);
  assert.deepEqual(patches(world), []);
});

test('TC-card-catches-up-09 an issue with no card while GraphQL is refused answers ok false and stays without a card', async () => {
  const world = await withoutCard({ limitOut: true });

  const result = await blocked(world);

  assert.equal(result.ok, false);
  assert.equal(world.github.board.has(ISSUE), false);
  assert.deepEqual(patches(world), []);
});

test('TC-card-catches-up-09 an archived card answers ok false with archived true, keeps its column and is written nowhere', async () => {
  const world = await made({ agent: null });
  world.github.archived.add(ISSUE);

  const result = await blocked(world);

  assert.equal(result.ok, false);
  assert.equal(result.archived, true);
  assert.equal(world.github.board.get(ISSUE), 'In review');
  assert.deepEqual(patches(world), []);
  assert.equal(projectCommands(world, 'item-edit').length, 0);
  assert.equal(projectCommands(world, 'item-add').length, 0);
});

test('TC-card-catches-up-09 a card the search leaves out is moved by gh project item-edit', async () => {
  const world = await made({ agent: null });
  world.github.searchOmits.add(ISSUE);

  const result = await blocked(world);

  assert.equal(result.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Blocked');
  assert.equal(projectCommands(world, 'item-edit').length, 1);
  assert.deepEqual(patches(world), []);
});

test('TC-card-catches-up-09 a project GitHub answers 404 for under users and orgs is moved by gh project item-edit', async () => {
  const world = await made({ agent: null });
  world.github.projectsOn = null;

  const result = await blocked(world);

  assert.equal(result.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Blocked');
  assert.equal(projectCommands(world, 'item-edit').length, 1);
  assert.deepEqual(patches(world), []);
});

test('TC-card-catches-up-09 an organization project is moved by a PATCH under orgs and no gh project command is sent', async () => {
  const world = await made({ agent: null });
  world.github.projectsOn = 'orgs';

  const result = await blocked(world);

  assert.equal(result.ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Blocked');
  assert.deepEqual(patches(world), [`gh api --method PATCH orgs/example-owner/projectsV2/1/items/${500000 + ISSUE} --input -`]);
  assert.deepEqual(world.github.commands.filter((line) => line.startsWith('gh project ')), []);
});
