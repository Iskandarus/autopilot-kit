import { MINUTE, catalogueConfig, entryCheck, tempFolder } from './support.mjs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { catalogue } from '../../../heavy/catalogue/entries.mjs';
import { main } from '../../../heavy/catalogue/runs.mjs';
import { openHistory } from '../../../heavy/history/store.mjs';
import { openLessons } from '../../../heavy/lessons/store.mjs';
import { recordRun } from '../history/support.mjs';

const COMMON = '<git-common-dir>';

function historyOf28() {
  const history = openHistory({ dir: tempFolder() });
  recordRun(history, entryCheck, { outcome: 'passed', ms: 28 * MINUTE, at: '2026-12-08T00:00:00.000Z' });
  return history;
}

const ownLessons = () => openLessons(join(tempFolder(), 'lessons.json'));

const summary = (entry) => [entry.name, entry.configuredMinutes, entry.effectiveMinutes, entry.folder, entry.priority, entry.log];

test('TC-run-catalogue-01 the catalogue holds every check with its limits, folder rule, priority and log, and runs --json prints it as one array', () => {
  const history = historyOf28();
  const entries = catalogue(catalogueConfig(), { history, commonDir: COMMON });
  const log = `${COMMON}/autopilot/logs/checks-<issue>-<sha>.log`;
  assert.deepEqual(entries.map(summary), [
    ['check-repo-form', 30, 30, 'worktree', 'belowNormal', log],
    ['node --test', 30, 35, 'worktree', 'belowNormal', log],
    ['flutter test (app)', 60, 60, 'worktree/app', 'belowNormal', log],
  ]);
  const node = entries[1];
  assert.deepEqual([node.command, node.args, node.ownTemp], ['node', ['--test', 'kit/scripts/**/*.test.mjs'], true]);

  const out = [];
  const code = main(['--json'], { config: catalogueConfig(), history, lessons: ownLessons(), commonDir: COMMON, out: (text) => out.push(text) });
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(out.join('\n')), entries);
});

test('TC-run-catalogue-01 the plain listing has one line per run', () => {
  const out = [];
  main([], { config: catalogueConfig(), history: historyOf28(), lessons: ownLessons(), commonDir: COMMON, out: (text) => out.push(text) });
  const lines = out.join('\n').split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[1], /^node --test {2}node --test kit\/scripts\/\*\*\/\*\.test\.mjs {2}worktree {2}limit 35 min \(configured 30\) {2}belowNormal /);
});
