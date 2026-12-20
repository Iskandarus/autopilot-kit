import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { runCloud, world } from '../in-cloud/support.mjs';
import { fresh } from '../local-limit/support.mjs';
import { NAMED, PROVIDERS, PYTEST, PYTEST_KEPT, SECRET, leaksIn, plant, watchPlace, whatByEvent, whatInHistory } from './support.mjs';

let restore = () => {};

beforeEach(plant);
afterEach(() => restore());

const EXAMPLES = [
  { name: 'with no --what', argv: ['--', ...PYTEST], kept: PYTEST_KEPT, raw: true },
  { name: 'with --what', argv: ['--what', `db ${SECRET} tests`, '--', ...PYTEST], kept: 'db <hidden> tests', raw: true },
  { name: 'with the value inside a URL', argv: ['--', 'psql', `postgres://u:${SECRET}@db/x`], kept: 'psql postgres://u:<hidden>@db/x', raw: false },
];

for (const provider of PROVIDERS) {
  for (const { name, argv, kept, raw } of EXAMPLES) {
    test(`TC-secrets-in-the-queue-01 a run in the cloud on ${provider.name} ${name} keeps its words with the value hidden in the queue and the history`, async () => {
      const { api } = world({ remote: provider.remote, project: NAMED });
      const { clock, dir } = fresh();
      const place = watchPlace({ dir, clock });
      const put = provider.put(clock, place.look);
      restore = put.restore;

      const { code, stderr } = await runCloud(['--cwd', api, ...argv], { clock, dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

      assert.equal(code, 0, stderr.join('\n'));
      const { state, list, json } = await place.seen();
      assert.deepEqual([state, json], [[kept], [kept]]);
      assert.ok(list.includes(`  ${kept}  key `), list);
      assert.deepEqual(whatByEvent(dir), [['joined', kept], ['admitted', kept], ['ended', kept]]);
      assert.deepEqual(await whatInHistory({ dir, clock }), [kept]);
      assert.deepEqual(leaksIn(dir), []);
      if (raw) assert.equal(put.gotRaw(), true, 'the container was not given the word as it was typed');
    });
  }
}
