import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownReport } from '../../../analyze/report.mjs';
import { OPUS, analyzeSessions, start } from '../sessions/support.mjs';

const SESSION = 'cccccccc-0000-4000-8000-00000000000c';
const JOURNAL = '.git/autopilot/run-2026-10-18-1753.md';

const bash = (command) => ({ type: 'tool_use', name: 'Bash', input: { command } });
const tool = (name, input) => ({ type: 'tool_use', name, input });
const request = (...content) => ({ model: OPUS, output: 10, content });

const REQUESTS = [
  request(bash(`cat >> ${JOURNAL} <<'EOF'\n- 337: ready posted\nEOF`)),
  request(bash(`cd /d/Programming/example-project && J=${JOURNAL} && sed -i 's/^- \\[ \\] a/- [x] a/' $J && grep -n "a" $J | head -2`)),
  request(tool('Edit', { file_path: `C:\\work\\example-project\\${JOURNAL.replaceAll('/', '\\')}`, old_string: 'a', new_string: 'b' })),
  request(bash(`node scripts/autopilot/skill.mjs log triage '{"issue":337,"fixed":1}' 2>/dev/null`)),
  request(bash(`cat >> ${JOURNAL} <<'EOF'\n- 337: merged\nEOF\nnode scripts/autopilot/skill.mjs next 2>/dev/null`)),
  { ...request(bash(`echo "- 337: comment" >> ${JOURNAL}`)), id: 'shared' },
  { ...request(bash('gh pr comment 361 --body "Lead review 1: passed."')), id: 'shared' },
  request(tool('Read', { file_path: JOURNAL })),
];

const withCount = (metrics, count) => ({ ...metrics, journalRequests: count, sessions: metrics.sessions.map((row) => ({ ...row, journalRequests: count })) });

test('TC-journal-no-own-call-03 the analyzer counts the Lead requests whose every tool call only edits the journal or only appends an event', () => {
  const { metrics } = analyzeSessions({ sessions: [{ id: SESSION, lead: REQUESTS }], events: [start(SESSION, 0)] });

  assert.deepEqual(metrics.journalRequests, { only: 4, of: 7 });
  assert.deepEqual(metrics.sessions.map((row) => row.journalRequests), [{ only: 4, of: 7 }]);
});

test('TC-journal-no-own-call-05 the Markdown report shows the count right after the Lead share and in the per-session table, n/a without it', () => {
  const { metrics } = analyzeSessions({ sessions: [{ id: SESSION, lead: [request()] }], events: [start(SESSION, 0)] });
  const counted = withCount(metrics, { only: 33, of: 277 });
  const unknown = withCount(metrics, undefined);

  assert.match(markdownReport(counted), /\n- Lead share: \d+%\n- Lead requests spent only on the journal: 33 of 277\n/);
  assert.match(markdownReport(counted), new RegExp(`\\| ${SESSION} \\| ${OPUS} \\| 0 \\| n/a \\| n/a \\| 33 of 277 \\|`));
  assert.match(markdownReport(unknown), /- Lead requests spent only on the journal: n\/a\n/);
  assert.match(markdownReport(unknown), new RegExp(`\\| ${SESSION} \\| ${OPUS} \\| 0 \\| n/a \\| n/a \\| n/a \\|`));
});
