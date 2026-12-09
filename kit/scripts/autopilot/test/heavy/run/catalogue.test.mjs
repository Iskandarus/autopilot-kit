import { MINUTE, until } from './support.mjs';
import { cli } from './cli.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue } from '../../../heavy/catalogue/entries.mjs';
import { catalogueConfig } from '../catalogue/support.mjs';

test('the catalogue lists the runs seen in the history after the configured checks', async () => {
  const run = cli(['run', 'cpu', '--holder', 'seen', '--', 'flutter', 'test', '--coverage']);
  const running = run.run();
  await until(() => run.clock.now() >= MINUTE, 'one heartbeat');
  run.child.emit('exit', 0);
  await running;
  const entries = catalogue(catalogueConfig(), { history: run.history });
  const seen = entries.at(-1);
  assert.equal(entries.length, 4);
  assert.deepEqual([seen.name, seen.command, seen.args, seen.seen, seen.effectiveMinutes], ['run: flutter test --coverage', 'flutter', ['test', '--coverage'], true, null]);
  assert.deepEqual(entries.slice(0, 3).map((entry) => entry.seen), [undefined, undefined, undefined]);
});
