import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { connect } from '../../../service/api.mjs';
import { fakeService } from '../../support/fake-service.mjs';

let service;

afterEach(() => service.close());

test('TC-creator-setup-04 addRow posts each row at its position, and a row already there is fine', async () => {
  service = await fakeService();
  const client = connect({ url: service.url, token: service.token });

  const answers = [];
  for (const [issue, title] of [[1, 'Read a CSV file and print its rows'], [2, 'Trim the cells'], [3, 'Describe the options in the README']]) answers.push(await client.addRow({ issue, title, position: issue }));
  answers.push(await client.addRow({ issue: 2, title: 'Trim the cells', position: 2 }));

  assert.deepEqual(answers, ['added', 'added', 'added', 'there']);
  assert.deepEqual(service.state.requests, Array(4).fill('POST /api/roadmap/rows'));
  assert.deepEqual(service.state.added.map(({ issue, position }) => [issue, position]), [[1, 1], [2, 2], [3, 3]]);
  assert.deepEqual((await client.roadmap()).map(({ issue, position, status }) => [issue, position, status]), [[1, 1, 'todo'], [2, 2, 'todo'], [3, 3, 'todo']]);
});

test('TC-creator-setup-04 addRow puts a row with a position before the rows from there on', async () => {
  service = await fakeService({ rows: [{ issue: 5, title: 'Later' }] });
  const client = connect({ url: service.url, token: service.token });

  await client.addRow({ issue: 4, title: 'First', position: 1 });

  assert.deepEqual((await client.roadmap()).map(({ issue, position }) => [issue, position]), [[4, 1], [5, 2]]);
});
