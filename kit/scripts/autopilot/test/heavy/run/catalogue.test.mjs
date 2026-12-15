import { MINUTE, until } from './support.mjs';
import { cli } from './cli.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue } from '../../../heavy/catalogue/entries.mjs';
import { main } from '../../../heavy/catalogue/runs.mjs';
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
  assert.deepEqual([seen.name, seen.command, seen.args, seen.seen, seen.effectiveMinutes], ['run: flutter test **', null, [], true, null]);
  assert.deepEqual(entries.slice(0, 3).map((entry) => entry.seen), [undefined, undefined, undefined]);
});

test('the plain listing shows a seen run by its kind alone, with no command', async () => {
  const run = cli(['run', 'cpu', '--holder', 'seen', '--', 'flutter', 'test', '--coverage']);
  const running = run.run();
  await until(() => run.clock.now() >= MINUTE, 'one heartbeat');
  run.child.emit('exit', 0);
  await running;
  const out = [];
  assert.equal(main([], { config: catalogueConfig(), history: run.history, lessons: run.lessons, commonDir: '<git-common-dir>', out: (text) => out.push(text) }), 0);
  assert.equal(out.join('\n').split('\n').at(-1), 'run: flutter test **  -  as given  no limit (seen)  -  -');
});
